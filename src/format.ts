import { ApiError } from './api'

const localTime = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const localDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })

export function activityTime(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || date.getFullYear() < 2000) return ''
  return date.toDateString() === new Date().toDateString() ? localTime.format(date) : localDate.format(date)
}

export function displayNumber(jid: string) {
  const [local, domain] = jid.split('@')
  const number = local.replace(/\D/g, '')
  if (domain === 's.whatsapp.net' && number.length >= 8) {
    if (number.startsWith('55') && (number.length === 12 || number.length === 13)) {
      return `+55 (${number.slice(2, 4)}) ${number.slice(4, -4)}-${number.slice(-4)}`
    }
    return `+${number}`
  }
  return local
}

export function initials(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('pt-BR')
}

export function avatarTone(value: string) {
  let sum = 0
  for (const character of value) sum += character.codePointAt(0) ?? 0
  return sum % 5
}

export function attachmentLabel(kind: string) {
  const labels: Record<string, string> = {
    image: 'Imagem', audio: 'Áudio', video: 'Vídeo', document: 'Documento',
    sticker: 'Figurinha', reaction: 'Reação', location: 'Localização', contact: 'Contato',
    revoke: 'Mensagem removida', revoked: 'Mensagem removida',
  }
  return labels[kind] ?? 'Mensagem'
}

export function splitMessageSignature(text: string) {
  const signature = /^\*([^*\r\n]+)\*(?:\n|$)/.exec(text)
  return signature ? { name: signature[1], body: text.slice(signature[0].length) } : undefined
}

export function errorText(error: unknown) {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return 'Não foi possível concluir a operação. Tente novamente.'
}
