import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent, ReactNode, UIEvent } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRightLeft, Check, CheckCheck, ChevronDown, ChevronUp,
  CircleAlert, CircleCheck, Clock3, Download, FileText, Image, LoaderCircle,
  MessageCircle, Mic, Paperclip, Reply, Search, Send, UserPlus, Video, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ApiError, attachmentKind } from './api';
import { EmojiTrigger } from './EmojiTrigger';
import type { SharedContact, WhatsAppMessage } from './contracts';
import { attachmentLabel, displayNumber, errorText, initials, splitMessageSignature } from './format';
import { messageReactions, reactionEmojiKey, type ReactionSummary } from './reactions';
import './chat.css';

export interface ChatAction {
  key: string;
  label: string;
  icon?: LucideIcon;
  tone?: 'primary' | 'danger' | 'neutral';
  onClick: () => void;
  disabled?: boolean;
}

export interface ChatSendInput {
  text: string;
  file?: File;
  replyToMessageId?: number;
  reactionToMessageId?: number;
  idempotencyKey: string;
}

export type ChatMessage = WhatsAppMessage;
type ChatSendResult = Pick<ChatMessage, 'id' | 'status'>;

type LoadMedia = (id: number, signal: AbortSignal) => Promise<Blob>;

interface ChatPanelProps {
  title: string;
  contactPhoto?: ReactNode;
  subtitle?: string;
  status?: { label: string; tone?: 'green' | 'purple' | 'amber' | 'neutral' };
  messages: ChatMessage[];
  loading?: boolean;
  error?: string | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onRetryHistory?: () => void;
  onBack?: () => void;
  actions?: ChatAction[];
  canCompose?: boolean;
  composeHint?: string;
  composerKey?: string;
  draftStore?: ChatDraftStore;
  typing?: string | null;
  onTyping?: (state: 'composing' | 'paused') => void;
  onSend?: (input: ChatSendInput) => Promise<ChatSendResult | void>;
  loadMedia?: LoadMedia;
  onAddContact?: (contact: SharedContact) => void;
}

type Draft = {
  text: string;
  file?: File;
  reply?: ChatMessage;
  idempotencyKey?: string;
  error?: string;
  sending?: boolean;
  confirmation?: { state: 'pending'; messageId: number } | { state: 'retry' | 'terminal' };
};

const emptyDraft: Draft = { text: '' };

export interface ChatDraftStore {
  read: (key: string) => Draft;
  update: (key: string, changes: Partial<Draft>) => void;
  clear: (key: string) => void;
  subscribe: (key: string, listener: () => void) => () => void;
}

export function createChatDraftStore(): ChatDraftStore {
  const drafts = new Map<string, Draft>();
  const listeners = new Map<string, Set<() => void>>();
  const read = (key: string) => drafts.get(key) ?? emptyDraft;
  const notify = (key: string) => listeners.get(key)?.forEach((listener) => listener());

  return {
    read,
    update(key, changes) {
      const draft = { ...read(key), ...changes };
      drafts.delete(key);
      if (draft.text || draft.file || draft.reply || draft.error || draft.sending) drafts.set(key, draft);
      if (drafts.size > 50) {
        const oldest = Array.from(drafts).find(([entryKey, item]) => entryKey !== key && !item.sending && !listeners.has(entryKey));
        if (oldest) drafts.delete(oldest[0]);
      }
      notify(key);
    },
    clear(key) {
      if (drafts.delete(key)) notify(key);
    },
    subscribe(key, listener) {
      const callbacks = listeners.get(key) ?? new Set<() => void>();
      callbacks.add(listener);
      listeners.set(key, callbacks);
      return () => {
        callbacks.delete(listener);
        if (!callbacks.size) listeners.delete(key);
      };
    },
  };
}

const maxText = 4096;
const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const sizeFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

function calendarLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Hoje';
  if (date.toDateString() === yesterday.toDateString()) return 'Ontem';
  return dateFormat.format(date);
}

function shortTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timeFormat.format(date) : '';
}

function fileSize(size?: number) {
  if (!size) return '';
  const unit = size >= 1024 * 1024 ? 'MB' : 'KB';
  const value = unit === 'MB' ? size / (1024 * 1024) : Math.max(1, size / 1024);
  return `${sizeFormat.format(value)} ${unit}`;
}

function actionIcon(key: string) {
  if (/transfer/i.test(key)) return ArrowRightLeft;
  if (/close|finish|encerrar/i.test(key)) return CircleCheck;
  return UserPlus;
}

function messageLabel(message: ChatMessage) {
  return message.text || message.mediaName || attachmentLabel(message.kind);
}

function mediaIcon(kind: string) {
  if (kind === 'image' || kind === 'sticker') return Image;
  if (kind === 'audio') return Mic;
  if (kind === 'video') return Video;
  return FileText;
}

function previewMime(message: ChatMessage) {
  const accepted = {
    image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    sticker: ['image/webp'],
    audio: ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav'],
    video: ['video/mp4', 'video/webm'],
  };
  const types = accepted[message.kind as keyof typeof accepted];
  const contentType = message.mediaType?.split(';', 1)[0].trim().toLowerCase();
  if (contentType && contentType !== 'application/octet-stream') {
    return Object.values(accepted).some(mimes => mimes.includes(contentType)) ? contentType : '';
  }
  return types?.[0] ?? '';
}

function saveFile(url: string, fileName: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

function ChatMedia({ message, loadMedia }: { message: ChatMessage; loadMedia?: LoadMedia }) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [previewFailed, setPreviewFailed] = useState(false);
  const attachment = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const objectUrl = useRef('');
  const mime = previewMime(message);
  const fileName = message.mediaName || `WhatsApp-${message.id}`;
  const Icon = mediaIcon(message.kind);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = '';
  }, []);

  const openMedia = useCallback(async (download: boolean) => {
    if (!loadMedia || request.current) return;
    if (objectUrl.current) {
      if (download) saveFile(objectUrl.current, fileName);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const blob = await loadMedia(message.id, controller.signal);
      if (controller.signal.aborted) return;
      const source = mime ? blob.slice(0, blob.size, mime) : blob;
      objectUrl.current = URL.createObjectURL(source);
      setUrl(objectUrl.current);
      if (download) saveFile(objectUrl.current, fileName);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(errorText(reason));
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [fileName, loadMedia, message.id, mime]);

  useEffect(() => {
    const node = attachment.current;
    if (!node || !loadMedia || !mime || objectUrl.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void openMedia(false);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMedia, mime, openMedia]);

  const preview = url && !previewFailed;
  const failPreview = () => setPreviewFailed(true);
  const label = message.mediaName || messageLabel({ ...message, text: '' });

  return (
    <div className="chat-attachment" ref={attachment}>
      {preview && mime.startsWith('image/') && <img src={url} alt={label} onError={failPreview} />}
      {preview && mime.startsWith('audio/') && <audio aria-label={label} src={url} controls preload="metadata" onError={failPreview} />}
      {preview && mime.startsWith('video/') && <video aria-label={label} src={url} controls playsInline preload="metadata" onError={failPreview} />}
      <button
        type="button"
        className="chat-attachment-button"
        onClick={() => void openMedia(true)}
        disabled={!loadMedia || loading}
        aria-label={`Baixar ${label}`}
      >
        <span className="chat-attachment-icon"><Icon size={18} /></span>
        <span className="chat-attachment-name">
          <strong>{label}</strong>
          <small>{loading ? 'Carregando…' : fileSize(message.mediaSize) || 'Baixar arquivo'}</small>
        </span>
        {loading ? <LoaderCircle className="chat-spin" size={17} /> : <Download size={17} />}
      </button>
      {previewFailed && <small className="chat-preview-unavailable">Prévia indisponível. Você ainda pode baixar o arquivo.</small>}
      {error && <span className="chat-inline-error" role="alert">{error}</span>}
    </div>
  );
}

function Delivery({ status }: { status: string }) {
  let Icon = Check;
  let label = 'Enviada';
  let tone = '';
  if (status === 'delivered' || status === 'read' || status === 'played') {
    Icon = CheckCheck;
    label = status === 'delivered' ? 'Entregue' : status === 'played' ? 'Reproduzida' : 'Lida';
    tone = status === 'delivered' ? '' : ' chat-delivery-read';
  } else if (status === 'pending') {
    Icon = Clock3;
    label = 'Aguardando confirmação';
  } else if (status === 'unknown' || status === 'failed') {
    Icon = CircleAlert;
    label = status === 'unknown' ? 'Envio sem confirmação' : 'Falha no envio';
    tone = ' chat-delivery-error';
  } else if (status !== 'sent') {
    return null;
  }
  return <span className={`chat-delivery${tone}`} aria-label={label} role="img" title={label}><Icon size={15} /></span>;
}

function sendProblem(status: 'unknown' | 'failed') {
  return status === 'unknown'
    ? 'O resultado do envio está indefinido. Consulte o status da mensagem no histórico.'
    : 'Falha no envio da mensagem.';
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  const lowercase = text.toLocaleLowerCase('pt-BR');
  const parts = [];
  let start = 0;
  for (let match = lowercase.indexOf(query); match > -1; match = lowercase.indexOf(query, start)) {
    parts.push(text.slice(start, match));
    start = match + query.length;
    parts.push(<mark key={match}>{text.slice(match, start)}</mark>);
  }
  parts.push(text.slice(start));
  return <>{parts}</>;
}

function MessageText({ message, query }: { message: ChatMessage; query: string }) {
  const text = messageLabel(message);
  const signature = message.direction === 'outgoing' ? splitMessageSignature(text) : undefined;
  return (
    <p className="chat-message-text">
      {signature
        ? <><strong><Highlight text={signature.name} query={query} /></strong>{signature.body && <><br /><Highlight text={signature.body} query={query} /></>}</>
        : <Highlight text={text} query={query} />}
    </p>
  );
}

interface MessageItemProps {
  message: ChatMessage;
  date: string;
  removed: boolean;
  target?: ChatMessage;
  targetRemoved: boolean;
  title: string;
  highlighted: boolean;
  query: string;
  canReply: boolean;
  sending?: boolean;
  onReply: (message: ChatMessage) => void;
  register: (id: number, node: HTMLDivElement | null) => void;
  onJump: (id: number) => void;
  loadMedia?: LoadMedia;
  onAddContact?: (contact: SharedContact) => void;
  reactions?: ReactionSummary;
  onReact?: ChatPanelProps['onSend'];
}

type ReactionAttempt = {
  emoji: string;
  key: string;
  pendingId?: number;
  canRetry?: boolean;
  error?: string;
};

function ContactCards({ contacts, onAddContact }: {
  contacts: SharedContact[];
  onAddContact?: (contact: SharedContact) => void;
}) {
  return (
    <div className="chat-contact-cards">
      {contacts.map((contact, index) => (
        <div className="chat-contact" key={index}>
          <div className="chat-contact-summary">
            <span className="chat-attachment-icon" aria-hidden="true"><UserPlus size={17} /></span>
            <span>
              <strong>{contact.name || 'Contato compartilhado'}</strong>
              {!!contact.phones?.length && <small>{displayNumber(`${contact.phones[0]}@s.whatsapp.net`)}{contact.phones.length > 1 ? ` · +${contact.phones.length - 1}` : ''}</small>}
            </span>
          </div>
          {onAddContact && <button type="button" className="chat-contact-action" onClick={() => onAddContact(contact)}>Adicionar contato</button>}
        </div>
      ))}
    </div>
  );
}

const MessageItem = memo(function MessageItem({
  message, date, removed, target, targetRemoved, title, highlighted, query,
  canReply, sending, onReply, register, onJump, loadMedia, onAddContact, reactions, onReact,
}: MessageItemProps) {
  const peer = message.direction === 'incoming';
  const groupSender = peer && message.chatJid.endsWith('@g.us') ? message.pushName || message.chatName : '';
  const className = `chat-message ${peer ? 'chat-incoming' : 'chat-outgoing'}${highlighted ? ' chat-match-current' : ''}`;
  const bindNode = useCallback((node: HTMLDivElement | null) => register(message.id, node), [register, message.id]);
  const [reactionAttempt, setReactionAttempt] = useState<ReactionAttempt>();
  const reactionInFlight = useRef(false);
  const [reacting, setReacting] = useState(false);
  const canAct = canReply && !removed && message.providerId && !['pending', 'failed', 'unknown'].includes(message.status);
  const canReact = Boolean(canAct && onReact);
  const confirmedReaction = reactions?.mine;

  useEffect(() => {
    if (reactionAttempt?.pendingId && confirmedReaction && confirmedReaction.id >= reactionAttempt.pendingId) {
      setReactionAttempt(undefined);
    }
  }, [confirmedReaction, reactionAttempt?.pendingId]);

  async function react(emoji: string, retry?: ReactionAttempt) {
    if (!onReact || !canReact || reactionInFlight.current) return;
    let attempt = retry;
    if (!attempt) {
      const alreadySelected = reactionEmojiKey(emoji) === reactionEmojiKey(confirmedReaction?.text ?? '');
      attempt = { emoji: alreadySelected ? '' : emoji, key: crypto.randomUUID() };
    }
    reactionInFlight.current = true;
    setReacting(true);
    setReactionAttempt(undefined);
    try {
      const result = await onReact({ text: attempt.emoji, reactionToMessageId: message.id, idempotencyKey: attempt.key });
      if (result?.status === 'pending') {
        setReactionAttempt({ ...attempt, pendingId: result.id, canRetry: true });
      } else if (result?.status === 'unknown' || result?.status === 'failed') {
        setReactionAttempt({ ...attempt, canRetry: false, error: sendProblem(result.status) });
      }
    } catch (error) {
      const canRetry = error instanceof ApiError && (error.status === 0 || error.code === 'invalid_response');
      setReactionAttempt({ ...attempt, canRetry, error: errorText(error) });
    } finally {
      reactionInFlight.current = false;
      setReacting(false);
    }
  }

  return (
    <li className="chat-message-item">
      {date && <div className="chat-date"><span>{date}</span></div>}
      <div className={className} ref={bindNode}>
        {canAct && (
          <div className="chat-message-actions">
            <button type="button" className="chat-icon-button chat-reply-action" onClick={() => onReply(message)} disabled={sending} aria-label="Responder a esta mensagem" title="Responder">
              <Reply size={17} />
            </button>
            {onReact && <EmojiTrigger reactions disabled={reacting || reactionAttempt?.canRetry} onSelect={emoji => { void react(emoji) }} />}
          </div>
        )}
        <div className="chat-bubble">
          {groupSender && <strong className="chat-sender">{groupSender}</strong>}
          {removed ? <p className="chat-removed">Mensagem apagada</p> : (
            <>
              {message.targetProviderId && (
                target ? (
                  <button type="button" className="chat-quote" onClick={() => onJump(target.id)}>
                    <strong>{target.direction === 'outgoing' ? 'Atendimento' : target.pushName || title}</strong>
                    <span>{targetRemoved ? 'Mensagem apagada' : messageLabel(target)}</span>
                  </button>
                ) : <div className="chat-quote"><span>Em resposta a uma mensagem anterior</span></div>
              )}
              {message.hasMedia && <ChatMedia message={message} loadMedia={loadMedia} />}
              {message.kind === 'contact'
                ? <ContactCards contacts={message.sharedContacts?.length ? message.sharedContacts : [{ name: message.text }]} onAddContact={onAddContact} />
                : (message.text || !message.hasMedia) && <MessageText message={message} query={query} />}
              {!!reactions?.groups.length && <div className="chat-reaction-chips" aria-label="Reações">
                {reactions.groups.map(group => group.mine && canReact
                  ? <button key={group.emoji} type="button" className="chat-reaction-chip chat-reaction-mine"
                    aria-label={`Remover reação ${group.emoji}`} title="Remover minha reação"
                    disabled={reacting || reactionAttempt?.canRetry} onClick={() => { void react(group.emoji) }}>
                    {group.emoji} {group.count}
                  </button>
                  : <span key={group.emoji} className={`chat-reaction-chip${group.mine ? ' chat-reaction-mine' : ''}`}>{group.emoji} {group.count}</span>)}
              </div>}
              {(reacting || reactionAttempt) && (
                <div className="chat-reaction-status" role="status">
                  {reacting ? 'Enviando reação…' : reactionAttempt?.error || 'Aguardando confirmação da reação.'}
                  {reactionAttempt?.canRetry && canReact && <button type="button" onClick={() => { void react(reactionAttempt.emoji, reactionAttempt) }}>Verificar reação</button>}
                  {reactionAttempt && <button type="button" onClick={() => setReactionAttempt(undefined)}>Fechar aviso</button>}
                </div>
              )}
            </>
          )}
          <div className="chat-message-meta">
            {!removed && message.editedAt && <span>Editada</span>}
            <time dateTime={message.timestamp}>{shortTime(message.timestamp)}</time>
            {!peer && !removed && <Delivery status={message.status} />}
          </div>
        </div>
      </div>
    </li>
  );
});

export function ChatPanel({
  title, contactPhoto, subtitle, status, messages, loading, error, hasMore, loadingMore, onLoadMore,
  onRetryHistory, onBack, actions = [], canCompose, composeHint, composerKey = title,
  draftStore, typing, onTyping, onSend, loadMedia, onAddContact,
}: ChatPanelProps) {
  const [localDraftStore] = useState(createChatDraftStore);
  const [searchKey, setSearchKey] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [showLatest, setShowLatest] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const messageList = useRef<HTMLOListElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const messageNodes = useRef(new Map<number, HTMLElement>());
  const focusedKey = useRef('');
  const previousLast = useRef<number | undefined>(undefined);
  const nearBottom = useRef(true);
  const pendingAnchor = useRef<{ id: number; offset: number } | null>(null);
  const typingState = useRef<{ send: NonNullable<ChatPanelProps['onTyping']>; last: number; timer: number } | null>(null);
  const drafts = draftStore ?? localDraftStore;
  const readDraft = useCallback(() => drafts.read(composerKey), [drafts, composerKey]);
  const subscribeDraft = useCallback((listener: () => void) => drafts.subscribe(composerKey, listener), [drafts, composerKey]);
  const draft = useSyncExternalStore(subscribeDraft, readDraft, readDraft);
  const composeEnabled = Boolean(canCompose ?? onSend) && Boolean(onSend);
  const composeLocked = Boolean(draft.sending || draft.confirmation);
  const pendingMessageId = draft.confirmation?.state === 'pending' ? draft.confirmation.messageId : undefined;
  const pendingMessageStatus = pendingMessageId === undefined ? undefined : messages.find((message) => message.id === pendingMessageId)?.status;
  const canVerify = draft.confirmation?.state === 'pending' || draft.confirmation?.state === 'retry';
  const searchOpen = searchKey === composerKey;
  const query = searchOpen ? searchText.trim().toLocaleLowerCase('pt-BR') : '';
  const who = /\p{L}/u.test(title) ? initials(title) : '';

  const { visible, byProvider, revoked, reactions } = useMemo(() => {
    const sorted = [...messages].sort((first, second) => first.id - second.id);
    const byProvider = new Map(sorted.filter((message) => message.providerId).map((message) => [message.providerId, message]));
    const revoked = new Set(sorted.flatMap((message) => message.kind === 'revoked' && message.targetProviderId ? [message.targetProviderId] : []));
    const visible = sorted.filter((message) => message.kind !== 'reaction' &&
      (message.kind !== 'revoked' || !message.targetProviderId || !byProvider.has(message.targetProviderId)));
    return { visible, byProvider, revoked, reactions: messageReactions(sorted) };
  }, [messages]);

  const matches = useMemo(() => query ? visible.filter((message) => (
    message.kind !== 'revoked' && !revoked.has(message.providerId) &&
    `${message.text} ${message.mediaName ?? ''}`.toLocaleLowerCase('pt-BR').includes(query)
  )) : [], [visible, query, revoked]);
  const resultIndex = Math.min(searchIndex, Math.max(matches.length - 1, 0));
  const highlighted = matches[resultIndex];
  const latestId = visible.at(-1)?.id;
  const oldestId = visible[0]?.id;
  const dayLabels = useMemo(() => visible.map((message) => calendarLabel(message.timestamp)), [visible]);
  const registerMessage = useCallback((id: number, node: HTMLDivElement | null) => {
    if (node) messageNodes.current.set(id, node);
    else messageNodes.current.delete(id);
  }, []);
  const jumpToMessage = useCallback((id: number) => {
    messageNodes.current.get(id)?.scrollIntoView({ block: 'center' });
  }, []);

  useLayoutEffect(() => {
    const history = historyRef.current;
    if (!history) return;
    if (focusedKey.current !== composerKey) {
      focusedKey.current = composerKey;
      previousLast.current = undefined;
      nearBottom.current = true;
      pendingAnchor.current = null;
      setShowLatest(false);
    }

    const anchor = pendingAnchor.current;
    if (anchor && !loadingMore) {
      const node = messageNodes.current.get(anchor.id);
      if (node) history.scrollTop += node.getBoundingClientRect().top - history.getBoundingClientRect().top - anchor.offset;
      pendingAnchor.current = null;
    } else if (!loadingMore && latestId !== previousLast.current) {
      if (nearBottom.current || previousLast.current === undefined) history.scrollTop = history.scrollHeight;
      else setShowLatest(true);
    }
    previousLast.current = latestId;
  }, [composerKey, latestId, oldestId, loadingMore]);

  useEffect(() => {
    const history = historyRef.current;
    const list = messageList.current;
    if (!history || !list) return;
    const observer = new ResizeObserver(() => {
      if (nearBottom.current && !pendingAnchor.current) history.scrollTop = history.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [composerKey]);

  useLayoutEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);

  const highlightedId = highlighted?.id;
  useLayoutEffect(() => {
    if (highlightedId !== undefined) messageNodes.current.get(highlightedId)?.scrollIntoView({ block: 'center' });
  }, [highlightedId]);

  useLayoutEffect(() => {
    const textarea = textArea.current;
    if (!textarea) return;
    const history = historyRef.current;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(128, textarea.scrollHeight)}px`;
    if (history && nearBottom.current) history.scrollTop = history.scrollHeight;
  }, [draft.text, draft.reply, draft.file, typing, composeEnabled]);

  useEffect(() => () => {
    const active = typingState.current;
    if (!active) return;
    window.clearTimeout(active.timer);
    active.send('paused');
    typingState.current = null;
  }, [composerKey, composeEnabled]);

  useEffect(() => {
    const current = readDraft();
    if (current.sending || current.confirmation?.state !== 'pending' || current.confirmation.messageId !== pendingMessageId || !pendingMessageStatus) return;
    if (['sent', 'delivered', 'read', 'played'].includes(pendingMessageStatus)) {
      drafts.clear(composerKey);
    } else if (pendingMessageStatus === 'unknown' || pendingMessageStatus === 'failed') {
      drafts.update(composerKey, {
        idempotencyKey: undefined,
        confirmation: { state: 'terminal' },
        error: sendProblem(pendingMessageStatus),
      });
    }
  }, [composerKey, draft.sending, drafts, pendingMessageId, pendingMessageStatus, readDraft]);

  const editDraft = useCallback((fields: Partial<Draft>) => {
    const current = readDraft();
    if (current.sending || current.confirmation) return;
    drafts.update(composerKey, { error: undefined, idempotencyKey: undefined, ...fields });
  }, [composerKey, drafts, readDraft]);

  function onScroll(event: UIEvent<HTMLElement>) {
    const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
    nearBottom.current = scrollHeight - scrollTop - clientHeight < 80;
    if (nearBottom.current) setShowLatest(false);
  }

  function goToLatest() {
    const history = historyRef.current;
    nearBottom.current = true;
    if (history) history.scrollTop = history.scrollHeight;
    setShowLatest(false);
  }

  function loadOlder() {
    const history = historyRef.current;
    if (!history || !onLoadMore || loadingMore) return;
    const top = history.getBoundingClientRect().top;
    const bottom = history.getBoundingClientRect().bottom;
    const firstVisible = visible.find(({ id }) => {
      const bounds = messageNodes.current.get(id)?.getBoundingClientRect();
      return bounds && bounds.bottom >= top && bounds.top <= bottom;
    });
    const node = firstVisible && messageNodes.current.get(firstVisible.id);
    if (node && firstVisible) pendingAnchor.current = { id: firstVisible.id, offset: node.getBoundingClientRect().top - top };
    onLoadMore();
  }

  function stopTyping() {
    const active = typingState.current;
    if (!active) return;
    window.clearTimeout(active.timer);
    active.send('paused');
    typingState.current = null;
  }

  function signalTyping(text: string) {
    if (!onTyping) return;
    if (!text.trim()) {
      stopTyping();
      return;
    }
    const now = Date.now();
    const previous = typingState.current;
    window.clearTimeout(previous?.timer);
    const refresh = !previous || now - previous.last > 5000;
    if (refresh) onTyping('composing');
    typingState.current = {
      send: onTyping,
      last: refresh ? now : previous.last,
      timer: window.setTimeout(stopTyping, 3000),
    };
  }

  function attach(file?: File) {
    if (!file || composeLocked) return;
    if (file.size === 0 || file.size > 16 * 1024 * 1024) {
      drafts.update(composerKey, { error: file.size === 0 ? 'O arquivo está vazio.' : 'O arquivo deve ter até 16 MB.' });
      return;
    }
    editDraft({ file });
    textArea.current?.focus();
  }

  function pasteAttachment(event: ClipboardEvent<HTMLTextAreaElement>) {
    const file = event.clipboardData.files[0];
    if (!file) return;
    event.preventDefault();
    attach(file);
  }

  async function send(verifying = false) {
    const attempt = readDraft();
    const { file, reply, confirmation } = attempt;
    const text = attempt.text.trim();
    if (!onSend || !composeEnabled || (!text && !file) || attempt.sending) return;
    if (confirmation?.state === 'terminal' || (confirmation && !verifying)) return;
    const kind = file && attachmentKind(file);
    if (text && (kind === 'audio' || kind === 'sticker')) {
      editDraft({ error: 'Envie o áudio ou a figurinha sem legenda. Para manter o texto, envie-o em uma mensagem separada.' });
      return;
    }

    const idempotencyKey = attempt.idempotencyKey ?? crypto.randomUUID();
    if (reply && !attempt.idempotencyKey && revoked.has(reply.providerId)) {
      editDraft({ reply: undefined, error: 'A mensagem citada foi apagada. Você pode enviar o texto sem a citação.' });
      return;
    }
    stopTyping();
    drafts.update(composerKey, { sending: true, idempotencyKey, error: undefined });
    try {
      const result = await onSend({ text, file, replyToMessageId: reply?.id, idempotencyKey });
      if (result?.status === 'pending') {
        drafts.update(composerKey, { sending: false, confirmation: { state: 'pending', messageId: result.id } });
      } else if (result?.status === 'unknown' || result?.status === 'failed') {
        drafts.update(composerKey, {
          sending: false,
          idempotencyKey: undefined,
          confirmation: { state: 'terminal' },
          error: sendProblem(result.status),
        });
      } else {
        drafts.clear(composerKey);
      }
      if (focusedKey.current === composerKey) goToLatest();
    } catch (reason) {
      const terminal = reason instanceof ApiError && (reason.code === 'send_unknown' || reason.code === 'send_failed');
      const needsVerification = reason instanceof ApiError && (reason.status === 0 || reason.status >= 500 || reason.code === 'invalid_response');
      drafts.update(composerKey, {
        sending: false,
        idempotencyKey: terminal ? undefined : idempotencyKey,
        confirmation: terminal ? { state: 'terminal' } : confirmation ?? (needsVerification ? { state: 'retry' } : undefined),
        error: terminal ? sendProblem(reason.code === 'send_unknown' ? 'unknown' : 'failed') : errorText(reason),
      });
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  function insertEmoji(emoji: string) {
    if (composeLocked) return;
    const textarea = textArea.current;
    const start = textarea?.selectionStart ?? draft.text.length;
    const end = textarea?.selectionEnd ?? start;
    const text = draft.text.slice(0, start) + emoji + draft.text.slice(end);
    if (text.length > maxText) {
      editDraft({ error: 'A mensagem atingiu o limite de 4.096 caracteres.' });
      return;
    }
    editDraft({ text });
    signalTyping(text);
    requestAnimationFrame(() => {
      textArea.current?.focus();
      textArea.current?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  function toggleSearch() {
    setSearchText('');
    setSearchIndex(0);
    setSearchKey(searchOpen ? '' : composerKey);
  }

  const selectReply = useCallback((message: ChatMessage) => {
    editDraft({ reply: message });
    textArea.current?.focus();
  }, [editDraft]);

  return (
    <section className="chat-panel" aria-label="Conversa">
      <header className="chat-header">
        {onBack && (
          <button type="button" className="chat-icon-button chat-back" aria-label="Voltar para as conversas" onClick={onBack}>
            <ArrowLeft size={20} />
          </button>
        )}
        <span className="chat-contact-avatar" aria-hidden="true">
          {who || <MessageCircle size={20} />}
          {contactPhoto}
        </span>
        <div className="chat-contact">
          <h2 title={title}>{title}</h2>
          {subtitle && <p title={subtitle}>{subtitle}</p>}
        </div>
        {status && <span className={`chat-contact-status chat-status-${status.tone ?? 'neutral'}`}>{status.label}</span>}
        <div className="chat-header-controls">
          <button
            type="button"
            className={`chat-icon-button chat-search-toggle${searchOpen ? ' is-active' : ''}`}
            aria-expanded={searchOpen}
            aria-label={searchOpen ? 'Fechar busca na conversa' : 'Buscar na conversa'}
            title="Buscar na conversa"
            onClick={toggleSearch}
          >
            <Search size={19} />
          </button>
          {actions.length > 0 && (
            <div className="chat-actions">
              {actions.map((action) => {
                const Icon = action.icon ?? actionIcon(action.key);
                return (
                  <button type="button" className={`chat-action chat-action-${action.tone ?? 'neutral'}`} key={action.key} onClick={action.onClick} disabled={action.disabled}>
                    <Icon size={17} /> <span>{action.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {searchOpen && (
        <div className="chat-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchInput}
            type="search"
            aria-label="Buscar nas mensagens carregadas"
            placeholder="Buscar nas mensagens carregadas"
            value={searchText}
            onChange={(event) => { setSearchText(event.target.value); setSearchIndex(0); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') toggleSearch();
              if (event.key === 'Enter' && matches.length) setSearchIndex((resultIndex + 1) % matches.length);
            }}
          />
          {query && <span className="chat-search-count" aria-live="polite">{matches.length ? `${resultIndex + 1} de ${matches.length}` : 'Sem resultados'}</span>}
          <button type="button" className="chat-icon-button" onClick={() => setSearchIndex((resultIndex + matches.length - 1) % matches.length)} disabled={!matches.length} aria-label="Resultado anterior"><ChevronUp size={17} /></button>
          <button type="button" className="chat-icon-button" onClick={() => setSearchIndex((resultIndex + 1) % matches.length)} disabled={!matches.length} aria-label="Próximo resultado"><ChevronDown size={17} /></button>
          <button type="button" className="chat-icon-button" onClick={toggleSearch} aria-label="Fechar busca"><X size={17} /></button>
        </div>
      )}

      <div className="chat-scroll-area">
        <div className="chat-history" ref={historyRef} onScroll={onScroll} role="region" aria-label="Histórico de mensagens" aria-busy={Boolean(loading)} tabIndex={0}>
          {hasMore && (
            <div className="chat-history-control">
              <button type="button" onClick={loadOlder} disabled={loadingMore}>
                {loadingMore ? <LoaderCircle className="chat-spin" size={15} /> : <ChevronUp size={15} />}
                {loadingMore ? 'Carregando…' : 'Carregar mensagens anteriores'}
              </button>
            </div>
          )}
          {error && (
            <div className="chat-history-error" role="alert">
              <CircleAlert size={17} /> <span>{error}</span>
              {onRetryHistory && <button type="button" onClick={onRetryHistory}>Tentar novamente</button>}
            </div>
          )}
          {!visible.length && !error && (
            <div className="chat-history-empty" role={loading ? 'status' : undefined}>
              <span>{loading ? <LoaderCircle className="chat-spin" size={23} /> : <MessageCircle size={23} />}</span>
              <p>{loading ? 'Carregando histórico…' : 'Nenhuma mensagem nesta conversa'}</p>
            </div>
          )}
          <ol className="chat-message-list" key={composerKey} ref={messageList}>
            {visible.map((message, index) => {
              const removed = message.kind === 'revoked' || revoked.has(message.providerId);
              const target = !removed && message.targetProviderId ? byProvider.get(message.targetProviderId) : undefined;
              return (
                <MessageItem
                  key={message.id} message={message} date={dayLabels[index] !== dayLabels[index - 1] ? dayLabels[index] : ''}
                  removed={removed} target={target} targetRemoved={!!target && revoked.has(target.providerId)}
                  title={title} highlighted={highlightedId === message.id} query={query}
                  canReply={composeEnabled} sending={composeLocked} onReply={selectReply}
                  register={registerMessage} onJump={jumpToMessage} loadMedia={loadMedia} onAddContact={onAddContact}
                  reactions={reactions.get(message.providerId)} onReact={onSend}
                />
              );
            })}
          </ol>
        </div>
        {showLatest && <button type="button" onClick={goToLatest} className="chat-scroll-latest"><ArrowDown size={16} /> Ir para o fim</button>}
      </div>

      {typing && <div className="chat-typing" role="status"><span aria-hidden="true"><i /><i /><i /></span>{typing}</div>}

      {composeEnabled ? (
        <form className="chat-composer" onSubmit={onSubmit}>
          {draft.reply && (
            <div className="chat-draft-detail chat-draft-reply">
              <Reply size={18} />
              <div><strong>{draft.reply.direction === 'outgoing' ? 'Atendimento' : draft.reply.pushName || title}</strong><span>{revoked.has(draft.reply.providerId) ? 'Mensagem apagada' : messageLabel(draft.reply)}</span></div>
              <button type="button" className="chat-icon-button" onClick={() => editDraft({ reply: undefined })} disabled={composeLocked} aria-label="Cancelar resposta"><X size={17} /></button>
            </div>
          )}
          {draft.file && (
            <div className="chat-draft-detail">
              <Paperclip size={18} />
              <div><strong>{draft.file.name}</strong><span>{fileSize(draft.file.size)}</span></div>
              <button type="button" className="chat-icon-button" onClick={() => editDraft({ file: undefined })} disabled={composeLocked} aria-label="Remover anexo"><X size={17} /></button>
            </div>
          )}
          {draft.error && <p className="chat-composer-error" role="alert"><CircleAlert size={16} /> {draft.error}</p>}
          {!draft.error && pendingMessageId !== undefined && <p className="chat-composer-pending" role="status"><Clock3 size={16} /> Aguardando confirmação do WhatsApp.</p>}
          <div className="chat-composer-input">
            <input
              type="file"
              ref={fileInput}
              hidden
              onChange={(event) => { attach(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }}
            />
            <button type="button" className="chat-icon-button" aria-label="Anexar arquivo" title="Anexar arquivo" onClick={() => fileInput.current?.click()} disabled={composeLocked}>
              <Paperclip size={21} />
            </button>
            <EmojiTrigger disabled={composeLocked} onSelect={insertEmoji} />
            <textarea
              ref={textArea}
              placeholder={draft.file ? 'Escreva uma legenda…' : 'Digite uma mensagem…'}
              aria-label={draft.file ? 'Legenda do anexo' : 'Mensagem'}
              rows={1}
              maxLength={maxText}
              value={draft.text}
              onChange={(event) => { editDraft({ text: event.target.value }); signalTyping(event.target.value); }}
              onBlur={stopTyping}
              onKeyDown={onComposerKey}
              onPaste={pasteAttachment}
              readOnly={composeLocked}
            />
            <button type="submit" className="chat-send" disabled={composeLocked || (!draft.text.trim() && !draft.file)} aria-label="Enviar mensagem" title="Enviar mensagem">
              {draft.sending ? <LoaderCircle className="chat-spin" size={20} /> : <Send size={19} />}
            </button>
          </div>
          <div className="chat-composer-footer">
            {draft.confirmation ? (
              <>
                {canVerify && <button type="button" onClick={() => { void send(true); }} disabled={draft.sending}>Verificar envio</button>}
                <button type="button" onClick={() => { drafts.clear(composerKey); textArea.current?.focus(); }} disabled={draft.sending}>Nova mensagem</button>
              </>
            ) : (
              <>
                <span className="chat-composer-keys">Enter para enviar · Shift + Enter para quebrar linha</span>
                {draft.text.length >= 3800 && <span>{draft.text.length} / {maxText}</span>}
              </>
            )}
          </div>
        </form>
      ) : composeHint && <div className="chat-composer-hint">{composeHint}</div>}
    </section>
  );
}
