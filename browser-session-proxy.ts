import type { IncomingMessage, ServerResponse } from 'node:http'

const cookieName = '__Host-chatgo-session'
const loginPath = '/auth/attendant/token'
const refreshPath = '/auth/refresh'
const logoutPath = '/auth/logout'
const sessionPaths = new Set([loginPath, refreshPath, logoutPath])
const cookiePart = /^[A-Za-z0-9_-]{1,160}$/

interface SessionCookie {
  id: string
  token: string
}

function sessionCookie(request: IncomingMessage): SessionCookie | undefined {
  const prefix = `${cookieName}=`
  const value = request.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(prefix))
  if (!value) return
  const [id, token, ...extra] = value.slice(prefix.length).split('.')
  if (!extra.length && id && token && cookiePart.test(id) && cookiePart.test(token)) return { id, token }
}

function setCookie(response: ServerResponse, value: string, maxAge: number) {
  response.setHeader('Set-Cookie', `${cookieName}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Strict`)
}

function send(response: ServerResponse, status: number, data: object) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(data))
}

function restGoError(response: ServerResponse, upstream: Response, data: Record<string, unknown>) {
  const retryAfter = upstream.headers.get('Retry-After')
  if (retryAfter) response.setHeader('Retry-After', retryAfter)
  send(response, upstream.status, {
    error: typeof data.error === 'string' ? data.error : undefined,
    code: typeof data.code === 'string' ? data.code : undefined,
  })
}

async function readLogin(request: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 8192) return
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function responseData(response: Response): Promise<Record<string, unknown>> {
  const data: unknown = await response.json().catch(() => null)
  return data && typeof data === 'object' ? data as Record<string, unknown> : {}
}

function credentials(data: Record<string, unknown>, expectedId?: string) {
  const { token, refreshToken, refreshExpiresAt, expiresAt, user } = data
  if (typeof token !== 'string' || typeof refreshToken !== 'string' || !cookiePart.test(refreshToken) ||
    typeof refreshExpiresAt !== 'string' || typeof expiresAt !== 'string' || !user || typeof user !== 'object') {
    throw new Error('Invalid RestGo credentials')
  }
  // The JWT comes from RestGo. Its ID only ties a tab to the cookie for the same session.
  const { jti } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { jti?: string }
  const maxAge = Math.floor((Date.parse(refreshExpiresAt) - Date.now()) / 1000)
  if (!jti || !cookiePart.test(jti) || (expectedId && jti !== expectedId) || !(maxAge > 0)) {
    throw new Error('Invalid RestGo session')
  }
  return { body: { token, expiresAt, refreshExpiresAt, user, browserSessionId: jti }, value: `${jti}.${refreshToken}`, maxAge }
}

export function browserSessionProxy(restGoURL: string, prefix = '/api') {
  const baseURL = restGoURL.replace(/\/+$/, '')

  return (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const url = (request.url ?? '').split('?', 1)[0]
    const path = url.startsWith(prefix) ? url.slice(prefix.length) : ''
    if (request.method !== 'POST' || request.headers['x-chatgo-session'] !== 'cookie' || !sessionPaths.has(path)) return next()

    const perform = async () => {
      if (request.headers['sec-fetch-site'] !== 'same-origin') {
        return send(response, 403, { error: 'same-origin ChatGO request required' })
      }

      const cookie = sessionCookie(request)
      const expectedId = request.headers['x-chatgo-session-id']
      if (path === logoutPath && !cookie) {
        setCookie(response, '', 0)
        return send(response, 200, { success: true })
      }
      if (path !== loginPath && (!cookie || (expectedId !== undefined && expectedId !== cookie.id))) {
        return send(response, 401, { error: 'invalid or expired refresh token' })
      }

      const headers = new Headers({ Accept: 'application/json' })
      // Caddy sanitizes the forwarded address before passing it over the private socket.
      const forwarded = prefix === '' ? request.headers['x-forwarded-for'] : request.socket.remoteAddress
      if (typeof forwarded === 'string') headers.set('X-Forwarded-For', forwarded)
      const post = (route: string, body?: string, token?: string) => {
        const upstreamHeaders = new Headers(headers)
        if (body !== undefined) upstreamHeaders.set('Content-Type', 'application/json')
        if (token) upstreamHeaders.set('Authorization', `Bearer ${token}`)
        return fetch(`${baseURL}${route}`, {
          method: 'POST', headers: upstreamHeaders, body, redirect: 'error', signal: AbortSignal.timeout(6500),
        })
      }

      const upstreamPath = path === loginPath ? loginPath : refreshPath
      const body = path === loginPath ? await readLogin(request) : JSON.stringify({ refreshToken: cookie?.token })
      if (body === undefined) return send(response, 413, { error: 'Solicitação de login muito grande.' })
      const upstream = await post(upstreamPath, body)
      const data = await responseData(upstream)
      if (!upstream.ok) {
        if (path === logoutPath && (upstream.status === 401 || data.code === 'attendant_required')) {
          setCookie(response, '', 0)
          return send(response, 200, { success: true })
        }
        return restGoError(response, upstream, data)
      }

      const session = credentials(data, path === loginPath ? undefined : cookie?.id)
      setCookie(response, session.value, session.maxAge)
      if (path === logoutPath) {
        // A successful refresh consumes the previous token. Keep its replacement if logout needs a retry.
        const logout = await post(logoutPath, undefined, session.body.token)
        if (!logout.ok && logout.status !== 401) return restGoError(response, logout, await responseData(logout))
        await logout.body?.cancel()
        setCookie(response, '', 0)
        return send(response, 200, { success: true })
      }
      send(response, 200, session.body)
    }

    void perform().catch(() => {
      if (!response.headersSent && !response.destroyed) send(response, 502, { error: 'Não foi possível concluir a autenticação no RestGo.' })
    })
  }
}
