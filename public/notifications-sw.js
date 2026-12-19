// Este worker atende notificações. Nenhuma resposta da API é interceptada ou armazenada.
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

function validId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512
}

// O mesmo atendimento pode voltar à mesma fila. Push e Realtime podem anunciar
// uma única mudança com alguns segundos de diferença (incluindo a consulta HTTP).
const queueDedupWindow = 15_000
function deliveryId(receipt) {
  return typeof receipt === 'string' ? receipt : receipt.id
}

function activeReceipts(receipts, now) {
  // Recibos antigos de fila não têm horário. Mensagens antigas mantêm sua deduplicação.
  return (receipts || []).filter(receipt =>
    typeof receipt === 'string' ? !receipt.startsWith('queue:') : receipt.until > now)
}

// A transação serializa avisos de abas diferentes, inclusive após o worker reiniciar.
// A base guarda somente identificadores e o último clique pendente de cada conta.
function updateAccount(userId, change) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('chatgo-notifications-v1', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('accounts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('accounts', 'readwrite')
      const store = tx.objectStore('accounts')
      const read = store.get(userId)
      let result
      read.onsuccess = () => {
        const account = read.result || { delivered: [], pending: null }
        account.delivered = activeReceipts(account.delivered, Date.now())
        result = change(account)
        store.put(account, userId)
      }
      tx.oncomplete = () => { db.close(); resolve(result) }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })
}

async function showNotice(notice, checkedFocus = false) {
  if (!notice || !validId(notice.id) || !validId(notice.userId) || typeof notice.title !== 'string' ||
      typeof notice.body !== 'string') return false
  const { userId, id } = notice
  if (!notice.test && !checkedFocus) {
    const windows = await appWindows()
    const focused = windows.filter(client => client.focused && client.visibilityState === 'visible')
    if ((await Promise.all(focused.map(identify))).some(profile =>
      profile?.userId === userId && (!notice.target?.slug || profile.slug === notice.target.slug))) return false
  }
  const isQueue = notice.target?.kind === 'queue' || id.startsWith('queue:')
  const reminder = id.startsWith('queue-reminder:')
  const receipt = isQueue && !reminder ? { id, until: Date.now() + queueDedupWindow } : id
  const claimed = await updateAccount(userId, account => {
    if (account.delivered.some(item => deliveryId(item) === id)) return false
    account.delivered = [...account.delivered.slice(-199), receipt]
    return true
  })
  if (!claimed) return false
  try {
    await self.registration.showNotification(notice.title, {
      body: notice.body, icon: '/notification-icon.png', lang: 'pt-BR',
      tag: JSON.stringify([userId, reminder ? 'queue-reminder:' + notice.target.slug : id]), renotify: isQueue, data: { userId, id, target: notice.target, test: notice.test === true },
    })
    return true
  } catch (error) {
    await updateAccount(userId, account => {
      account.delivered = account.delivered.filter(item => deliveryId(item) !== id || item.until !== receipt.until)
    })
    throw error
  }
}

function isAppWindow(client) {
  if (client?.type !== 'window') return false
  const url = new URL(client.url)
  return url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html')
}

async function appWindows() {
  return (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(isAppWindow)
}

async function closeAccountNotifications(userId, senderId, binding) {
  const remaining = await updateAccount(userId, account => {
    account.bindings = (account.bindings || []).filter(item => item.id !== binding && item.expires > Date.now())
    return account.bindings.length
  })
  if (remaining) return
  const others = (await appWindows()).filter(client => client.id !== senderId)
  if ((await Promise.all(others.map(identify))).some(profile => profile?.userId === userId)) return
  for (const notice of await self.registration.getNotifications()) {
    if (notice.data?.userId === userId) notice.close()
  }
  await updateAccount(userId, account => {
    account.pending = null
    account.history = []
    account.push = null
  })
}

async function resumeClick(client, userId) {
  const { pending, history } = await updateAccount(userId, account => {
    const pending = account.pending?.expires > Date.now() ? account.pending : null
    const history = (account.history || []).filter(item => Date.now() - item.createdAt < 86_400_000)
    account.pending = null
    account.history = []
    return { pending, history }
  })
  if (history.length) client.postMessage({ type: 'chatgo:history', userId, items: history })
  if (pending) client.postMessage({ type: 'chatgo:open', userId, id: pending.id, target: pending.target })
}

self.addEventListener('message', event => {
  if (!isAppWindow(event.source)) return
  const { type, notice, userId } = event.data || {}
  if (type === 'chatgo:notify') {
    event.waitUntil(showNotice(notice).then(shown => event.ports[0]?.postMessage(shown))
      .catch(() => event.ports[0]?.postMessage(false)))
  } else if (type === 'chatgo:resume' && validId(userId)) {
    event.waitUntil(resumeClick(event.source, userId))
  } else if (type === 'chatgo:logout' && validId(userId)) {
    event.waitUntil(closeAccountNotifications(userId, event.source.id, event.data.binding))
  } else if (type === 'chatgo:push-preferences' && validId(userId)) {
    const { messages, queue, binding, slug, expires } = event.data
    if (!validId(binding) || !validId(slug) || !Number.isFinite(expires)) return
    event.waitUntil(updateAccount(userId, account => {
      account.push = { messages: messages === true, queue: queue === true }
      account.bindings = (account.bindings || []).filter(item => item.id !== binding && item.expires > Date.now())
      if (messages || queue) account.bindings.push({ id: binding, slug, expires })
    }).then(() => event.ports[0]?.postMessage(true)).catch(() => event.ports[0]?.postMessage(false)))
  }
})

function identify(client) {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    function finish(profile) {
      clearTimeout(timer)
      channel.port1.close()
      resolve(typeof profile === 'string' ? { userId: profile } : profile)
    }
    const timer = setTimeout(() => finish(null), 500)
    channel.port1.onmessage = event => finish(event.data)
    try {
      client.postMessage({ type: 'chatgo:identify' }, [channel.port2])
    } catch {
      finish(null)
    }
  })
}

async function openNotice({ userId, id, target: metadata, test }) {
  if (!validId(userId) || !validId(id)) return
  const windows = await appWindows()
  const profiles = await Promise.all(windows.map(identify))
  const target = windows.find((_, index) => profiles[index]?.userId === userId && profiles[index].slug === metadata?.slug)
    || windows.find((_, index) => profiles[index]?.userId === userId)
  if (target) {
    try {
      await target.focus()
      if (!test) target.postMessage({ type: 'chatgo:open', userId, id, target: metadata })
      return
    } catch { /* A aba pode ter sido fechada enquanto o usuário clicava. */ }
  }
  if (!test) await updateAccount(userId, account => {
    account.pending = { id, target: metadata, expires: Date.now() + 10 * 60_000 }
  })
  await self.clients.openWindow('/')
}

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(openNotice(event.notification.data || {}))
})

async function receivePush(payload) {
  if (!payload || !validId(payload.userId) || !validId(payload.id) || !validId(payload.slug) ||
      !['message', 'queue'].includes(payload.kind)) return
  const { userId, id, slug, kind } = payload
  const reminder = kind === 'queue' && id.startsWith('queue-reminder:')
  const target = { id, slug, kind, createdAt: Date.now() }
  if (Number.isSafeInteger(payload.conversationId) && payload.conversationId > 0) target.conversationId = payload.conversationId
  const windows = await appWindows()
  const profiles = await Promise.all(windows.map(identify))
  const accountWindows = windows.filter((_, index) => profiles[index]?.userId === userId)
  const channelWindows = windows.filter((_, index) => profiles[index]?.userId === userId && profiles[index].slug === slug)
  const fresh = await updateAccount(userId, account => {
    if (!(kind === 'message' ? account.push?.messages : account.push?.queue)) return false
    if (!account.bindings?.some(item => item.slug === slug && item.expires > Date.now())) return false
    const receipts = activeReceipts(account.pushReceipts, target.createdAt)
    if (receipts.some(item => deliveryId(item) === id)) return false
    const receipt = kind === 'queue' && !reminder ? { id, until: target.createdAt + queueDedupWindow } : id
    account.pushReceipts = [...receipts.slice(-199), receipt]
    // Sem uma aba autenticada para receber o aviso, ele fica disponível para o próximo login.
    if (!accountWindows.length && !account.delivered.some(item => deliveryId(item) === id)) {
      const history = (account.history || []).filter(item => item.id !== id && target.createdAt - item.createdAt < 86_400_000)
      account.history = [...history.slice(-59), target]
    }
    return true
  })
  if (!fresh) return
  // Somente o canal selecionado é acompanhado em tempo real em cada aba.
  for (const client of accountWindows) {
    if (reminder || !channelWindows.includes(client)) {
      client.postMessage({ type: 'chatgo:history', userId, items: [target] })
    }
  }
  if (reminder || !channelWindows.some(client => client.focused && client.visibilityState === 'visible')) await showNotice({
    userId, id, target, title: 'ChatGO',
    body: reminder ? 'Há clientes aguardando na fila dos seus setores.' :
      kind === 'message' ? 'Você recebeu uma nova mensagem.' : 'Há uma atualização nos seus atendimentos.',
  }, true)
}

self.addEventListener('push', event => {
  let payload
  try { payload = event.data?.json() } catch { return }
  event.waitUntil(receivePush(payload))
})
