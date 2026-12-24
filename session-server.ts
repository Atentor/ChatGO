import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { setTimeout } from 'node:timers/promises'
import { browserSessionProxy } from './browser-session-proxy.ts'

const socket = '/run/chatgo/session.sock'
const restGoURL = process.env.RESTGO_URL ?? ''
const [command, ...args] = process.argv.slice(2)
const handle = browserSessionProxy(restGoURL, '')
const server = createServer((request, response) => {
  handle(request, response, () => { response.writeHead(404).end() })
})

rmSync(socket, { force: true })
await new Promise<void>((resolve, reject) => {
  server.once('error', reject)
  server.listen(socket, resolve)
})

const caddy = spawn(command, args, { stdio: 'inherit' })
const readiness = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => caddy.kill(signal))

function stop(code: number) {
  readiness.abort()
  server.close()
  server.closeAllConnections()
  process.exitCode = code
}

caddy.once('error', () => {
  console.error('Não foi possível iniciar o Caddy.')
  stop(1)
})
caddy.once('exit', (code, signal) => stop(code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)))

const port = process.env.CHATGO_PORT ?? '8080'
while (!readiness.signal.aborted) {
  const signal = AbortSignal.any([readiness.signal, AbortSignal.timeout(2000)])
  const response = await fetch(`http://127.0.0.1:${port}/`, { signal }).catch(() => undefined)
  await response?.body?.cancel()
  if (response?.ok) {
    console.log(`ChatGO online na porta ${port}.`)
    break
  }
  await setTimeout(1000, undefined, { signal: readiness.signal }).catch(() => {})
}
