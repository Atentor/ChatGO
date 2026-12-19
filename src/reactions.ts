import type { MessageReaction, WhatsAppMessage } from './contracts'

export interface ReactionSummary {
  mine?: MessageReaction
  groups: Array<{ emoji: string; count: number; mine: boolean }>
}

export function reactionEmojiKey(emoji: string) {
  return emoji.replace(/[\uFE0E\uFE0F]/g, '')
}

export function messageReactions(messages: WhatsAppMessage[]) {
  const byTarget = new Map<string, Map<string, MessageReaction>>()
  function record(chatJid: string, target: string, reaction: MessageReaction) {
    let participants = byTarget.get(target)
    if (!participants) {
      participants = new Map()
      byTarget.set(target, participants)
    }
    const actor = reaction.direction === 'outgoing' ? 'self' : chatJid.endsWith('@g.us') ? reaction.senderJid : 'peer'
    const current = participants.get(actor)
    const order = current ? Date.parse(reaction.timestamp) - Date.parse(current.timestamp) : 1
    if (!current || order > 0 || (order === 0 && reaction.id > current.id)) participants.set(actor, reaction)
  }

  for (const message of messages) {
    for (const reaction of message.reactions ?? []) {
      record(message.chatJid, message.providerId, reaction)
    }
    if (message.kind === 'reaction' && message.targetProviderId &&
        ['received', 'sent', 'delivered', 'read', 'played'].includes(message.status)) {
      record(message.chatJid, message.targetProviderId, message)
    }
  }

  const summaries = new Map<string, ReactionSummary>()
  for (const [target, participants] of byTarget) {
    const groups = new Map<string, ReactionSummary['groups'][number]>()
    for (const reaction of participants.values()) {
      if (!reaction.text) continue
      const key = reactionEmojiKey(reaction.text)
      const group = groups.get(key) ?? { emoji: reaction.text, count: 0, mine: false }
      group.count++
      if (reaction.direction === 'outgoing') group.mine = true
      groups.set(key, group)
    }
    summaries.set(target, { mine: participants.get('self'), groups: [...groups.values()] })
  }
  return summaries
}
