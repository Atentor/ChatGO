export type BrowserNotificationPermission = NotificationPermission | 'unsupported' | 'insecure'

export interface PushNotice {
  id: string
  slug: string
  kind: 'message' | 'queue'
  createdAt: number
  conversationId?: number
}

interface BrowserNotice {
  userId: string
  id: string
  title: string
  body: string
  test?: boolean
  target?: PushNotice
}

const workerPath = '/notifications-sw.js'
let registration: Promise<ServiceWorkerRegistration> | undefined
let tabBinding: string | undefined

// A sessão de cada aba pode acompanhar um canal diferente no mesmo navegador.
export function notificationBindingId(): string {
  if (!tabBinding) {
    try {
      tabBinding = sessionStorage.getItem('chatgo.push.tab') || crypto.randomUUID()
      sessionStorage.setItem('chatgo.push.tab', tabBinding)
    } catch { tabBinding = crypto.randomUUID() }
  }
  return tabBinding
}

export function getNotificationPermission(): BrowserNotificationPermission {
  if (!window.isSecureContext) return 'insecure'
  if (!('Notification' in window) || !('serviceWorker' in navigator) ||
      !('ServiceWorkerRegistration' in window) || !('showNotification' in ServiceWorkerRegistration.prototype)) {
    return 'unsupported'
  }
  return Notification.permission
}

export function getNotificationRegistration(): Promise<ServiceWorkerRegistration> {
  if (!registration) {
    registration = navigator.serviceWorker.register(workerPath, { scope: '/' })
      .then(() => navigator.serviceWorker.ready)
      .catch(error => {
        registration = undefined
        throw error
      })
  }
  return registration
}

// O componente chama esta função diretamente no clique de ativação.
export async function requestNotificationPermission(): Promise<BrowserNotificationPermission> {
  const current = getNotificationPermission()
  const permission = current === 'default' ? await Notification.requestPermission() : current
  if (permission === 'granted') await getNotificationRegistration()
  return permission
}

export async function showBrowserNotification(notice: BrowserNotice): Promise<boolean> {
  if (getNotificationPermission() !== 'granted') return false
  try {
    const worker = (await getNotificationRegistration()).active
    if (!worker) return false
    return await new Promise<boolean>(resolve => {
      const channel = new MessageChannel()
      function finish(shown: boolean) {
        window.clearTimeout(timeout)
        channel.port1.close()
        resolve(shown)
      }
      const timeout = window.setTimeout(() => finish(false), 8_000)
      channel.port1.onmessage = event => finish(event.data === true)
      worker.postMessage({ type: 'chatgo:notify', notice }, [channel.port2])
    })
  } catch {
    return false
  }
}

export function listenNotificationClicks(userId: string, onOpen: (id: string, target?: PushNotice) => void,
  onReplay?: (items: PushNotice[]) => void, activeSlug?: string): () => void {
  if (!('serviceWorker' in navigator)) return () => {}
  let active = true
  const workerURL = new URL(workerPath, location.origin).href
  function onMessage(event: MessageEvent) {
    const source = event.source as ServiceWorker | null
    if (!active || source?.scriptURL !== workerURL) return
    if (event.data?.type === 'chatgo:identify') event.ports[0]?.postMessage({ userId, slug: activeSlug })
    if (event.data?.type === 'chatgo:open' && event.data.userId === userId && typeof event.data.id === 'string') {
      onOpen(event.data.id, event.data.target)
    }
    if (event.data?.type === 'chatgo:history' && event.data.userId === userId && Array.isArray(event.data.items)) {
      onReplay?.(event.data.items)
    }
  }
  navigator.serviceWorker.addEventListener('message', onMessage)
  // Um clique com a central fechada pode ter aberto a página antes do login.
  void navigator.serviceWorker.getRegistration('/').then(existing => {
    if (active && existing?.active?.scriptURL === workerURL) {
      existing.active.postMessage({ type: 'chatgo:resume', userId })
    }
  }).catch(() => {})
  return () => {
    active = false
    navigator.serviceWorker.removeEventListener('message', onMessage)
  }
}

export async function closeAccountNotifications(userId: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const worker = (await navigator.serviceWorker.getRegistration('/'))?.active
  if (worker?.scriptURL === new URL(workerPath, location.origin).href) {
    worker.postMessage({ type: 'chatgo:logout', userId, binding: notificationBindingId() })
  }
}
