import type { RestGoApi } from './api'
import { getNotificationPermission, getNotificationRegistration, notificationBindingId } from './browserNotifications'

interface PushPreferences { system: boolean; messages: boolean; queue: boolean }

function keyMatches(subscription: PushSubscription, publicKey: string) {
  const current = subscription.options.applicationServerKey
  if (!current) return false
  const encoded = btoa(String.fromCharCode(...new Uint8Array(current)))
  return encoded.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') === publicKey.replace(/=+$/, '')
}

function saveWorkerPreferences(registration: ServiceWorkerRegistration, userId: string, slug: string, expires: number,
  messages: boolean, queue: boolean) {
  return new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => finish(false), 8_000)
    function finish(ok: boolean) {
      window.clearTimeout(timer)
      channel.port1.close()
      if (ok) resolve()
      else reject(new Error('Não foi possível atualizar as preferências de notificações neste navegador.'))
    }
    channel.port1.onmessage = event => finish(event.data === true)
    if (!registration.active) { finish(false); return }
    registration.active.postMessage({ type: 'chatgo:push-preferences', userId, messages, queue, binding: notificationBindingId(), slug, expires }, [channel.port2])
  })
}

export async function syncNotificationPush(api: RestGoApi, slug: string, preferences: PushPreferences, signal?: AbortSignal) {
  if (!api.session || !slug) return
  const userId = api.session.user.id
  const enable = preferences.system && (preferences.messages || preferences.queue) && getNotificationPermission() === 'granted'
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    if (enable) throw new Error('Este navegador não oferece notificações com a central fechada.')
    return
  }
  async function sync() {
    const checkSession = () => {
      signal?.throwIfAborted()
      if (api.session?.user.id !== userId) throw new DOMException('A conta mudou.', 'AbortError')
    }
    checkSession()
    const registration = enable ? await getNotificationRegistration() : await navigator.serviceWorker.getRegistration('/')
    if (!registration?.active) return
    checkSession()
    const expires = Date.parse(api.session?.refreshExpiresAt || '') || Date.now() + 86_400_000
    await saveWorkerPreferences(registration, userId, slug, expires, enable && preferences.messages, enable && preferences.queue)
    let subscription = await registration.pushManager.getSubscription()
    checkSession()
    if (!enable) {
      // Um endpoint do navegador pode atender outras contas ou sessões deste mesmo site.
      if (subscription) await api.removePushSubscription(slug, subscription.endpoint, signal)
      return
    }
    const key = await api.pushPublicKey(signal)
    checkSession()
    if (subscription && !keyMatches(subscription, key)) {
      await subscription.unsubscribe()
      subscription = null
      checkSession()
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      checkSession()
    }
    await api.savePushSubscription(slug, subscription.toJSON(), { messages: preferences.messages, queue: preferences.queue }, signal)
  }
  // Todas as abas do site usam a mesma assinatura do navegador.
  if (navigator.locks) await navigator.locks.request('chatgo-push-subscription', { signal }, sync)
  else await sync()
}
