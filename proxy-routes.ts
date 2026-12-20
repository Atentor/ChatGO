// Caminhos relativos à raiz do RestGo. O Vite e a imagem Caddy usam a mesma lista.
const routes: Record<string, string[]> = {
  GET: [
    '/whatsapp/chatgo/account',
    '/auth/session', '/auth/attendant/session', '/realtime',
    '/storage/files/:uuid/download', '/whatsapp/sessions', '/whatsapp/notifications/key',
    '/whatsapp/master/departments', '/whatsapp/master/attendants', '/whatsapp/master/attendant-users',
    '/whatsapp/master/sessions/:slug/status', '/whatsapp/master/sessions/:slug/qr',
    '/whatsapp/:slug/attendance', '/whatsapp/:slug/attendance/history', '/whatsapp/:slug/attendance/directory',
    '/whatsapp/:slug/attendance/status', '/whatsapp/:slug/conversations', '/whatsapp/:slug/messages',
    '/whatsapp/:slug/messages/:id', '/whatsapp/:slug/messages/:id/media', '/whatsapp/:slug/contacts', '/whatsapp/:slug/contacts/avatar',
  ],
  POST: [
    '/whatsapp/chatgo/register', '/whatsapp/chatgo/accept', '/whatsapp/chatgo/confirmation', '/whatsapp/chatgo/invitations', '/whatsapp/master/sessions',
    '/auth/attendant/token', '/auth/refresh', '/auth/logout', '/realtime/token',
    '/whatsapp/master/attendants', '/whatsapp/master/departments', '/whatsapp/master/sessions/:slug/connect',
    '/whatsapp/:slug/attendance/:id/claim', '/whatsapp/:slug/messages', '/whatsapp/:slug/messages/:id/read',
    '/whatsapp/:slug/presence', '/whatsapp/:slug/contacts',
  ],
  PUT: [
    '/whatsapp/chatgo/plan',
    '/whatsapp/master/attendants/:uuid', '/whatsapp/master/departments/:id',
    '/whatsapp/:slug/attendance', '/whatsapp/:slug/contacts/:id', '/whatsapp/:slug/notifications/subscription',
  ],
  DELETE: ['/whatsapp/:slug/attendance/:id', '/whatsapp/:slug/notifications/subscription'],
}

const parameterPatterns: Record<string, string> = {
  ':slug': '[a-z0-9]+(-[a-z0-9]+)*',
  ':id': '[0-9]+',
  ':uuid': '[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}',
}

const allowed = new Map(Object.entries(routes).map(([method, paths]) => {
  const patterns = paths.map(path => path.split('/').map(part => parameterPatterns[part] ?? part).join('/'))
  return [method, new RegExp(`^(${patterns.join('|')})$`)] as const
}))

export function allowsProxyRequest(method: string, path: string): boolean {
  if (path.startsWith('/whatsapp/admin/') || path.startsWith('/whatsapp/sessions/')) return false
  return allowed.get(method)?.test(path) ?? false
}

// Durante o build Docker, grava na configuração do Caddy os mesmos padrões usados no Vite.
if (import.meta.main) {
  for (const [method, pattern] of allowed) {
    // RegExp.source escapa barras para literais JavaScript. RE2 recebe o padrão como texto.
    const pathPattern = pattern.source.replaceAll('\\/', '/')
    console.log(`@allowed${method} {
    method ${method}
    path_regexp ${pathPattern}
}
import restgo @allowed${method}`)
  }
}
