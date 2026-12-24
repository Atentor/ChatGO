export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  active: boolean;
  emailConfirmed: boolean;
  privilegeTag?: string;
  isMaster?: boolean;
}

export interface AuthSession {
  token: string;
  expiresAt: string;
  refreshToken?: string;
  refreshExpiresAt: string;
  browserSessionId?: string;
  user: AuthUser;
  account?: ChatGoAccount;
}

export interface ChatGoAccount {
  role: 'owner' | 'attendant' | 'legacy';
  status: 'active' | 'pending' | 'pending_email';
  companyId?: number;
  companyName?: string;
}

export type AttendanceView = 'mine' | 'queue' | 'history';

export interface WhatsAppSession {
  slug: string;
  name: string;
  state: string;
  canRead: boolean;
  canSend: boolean;
  realtimePresence?: boolean;
}

export interface Attendance {
  id: number;
  sessionSlug: string;
  chatJid: string;
  contactName: string;
  departmentId: number;
  departmentName: string;
  departmentActive: boolean;
  attendantId: string;
  attendantName: string;
  openedAt: string;
}

export interface AttendanceHistory extends Omit<Attendance, "departmentActive"> {
  conversationId: number;
  closedAt: string;
}

export interface AttendanceDirectory {
  departments: Array<{ id: number; name: string; canOpen: boolean }>;
  attendants: Array<{ userId: string; fullName: string; departmentIds: number[] }>;
}

export interface AttendanceRoute {
  chatJid: string;
  departmentId: number;
  attendantId?: string;
  openedAt?: string;
}

export interface ConversationAttendance {
  conversationId: number;
  canRoute: boolean;
  attendance: Attendance | null;
}

export type MessageDirection = "incoming" | "outgoing";

export interface WhatsAppConversation {
  id: number;
  chatJid: string;
  name: string;
  lastMessageId: number;
  lastKind: string;
  lastText: string;
  lastDirection: MessageDirection;
  lastTimestamp: string;
}

export interface SharedContact {
  name: string;
  phones?: string[];
}

export interface SavedContact {
  id: number;
  name: string;
  phone: string;
  chatJid: string;
}

export interface MessageReaction {
  id: number;
  text: string;
  direction: MessageDirection;
  senderJid: string;
  timestamp: string;
}

export interface WhatsAppMessage {
  id: number;
  providerId: string;
  chatJid: string;
  chatName?: string;
  senderJid: string;
  pushName?: string;
  direction: MessageDirection;
  kind: string;
  text: string;
  status: string;
  statusAt: string;
  mediaType?: string;
  mediaName?: string;
  mediaSize?: number;
  hasMedia: boolean;
  sharedContacts?: SharedContact[];
  reactions?: MessageReaction[];
  targetProviderId?: string;
  timestamp: string;
  editedAt?: string;
}

export type AttachmentKind = "image" | "video" | "audio" | "sticker" | "document";
export type PresenceState = "subscribe" | "composing" | "paused";

export interface SendMessage {
  chatJid: string;
  kind?: AttachmentKind | "text" | "reaction";
  text?: string;
  file?: File;
  replyToMessageId?: number;
  reactionToMessageId?: number;
  idempotencyKey: string;
}

export interface CursorPage<T> {
  data: T[];
  nextCursor: number | null;
}

export interface ListPage<T> {
  data: T[];
  page: number;
  page_size: number;
  has_more: boolean;
}

interface RealtimeEnvelope {
  id: string;
  version: 1;
  channel: string;
  timestamp: string;
}

export type RealtimeEvent = RealtimeEnvelope & (
  | {
      event: "whatsapp.message.received" | "whatsapp.message.sent" | "whatsapp.message.updated"
        | "whatsapp.message.deleted" | "whatsapp.message.delivered" | "whatsapp.message.read";
      data: { sessionSlug: string; message: WhatsAppMessage; eventId?: number; editedAt?: string };
    }
  | {
      event: "whatsapp.chat.typing" | "whatsapp.chat.recording" | "whatsapp.chat.paused";
      data: { sessionSlug: string; chatJid: string; senderJid: string };
    }
  | {
      event: "whatsapp.presence.updated";
      data: { sessionSlug: string; chatJid: string; available: boolean; lastSeen?: string };
    }
  | {
      event: "whatsapp.instance.connected" | "whatsapp.instance.disconnected";
      data: { sessionSlug: string; state: string };
    }
  | { event: "whatsapp.attendance.updated"; data: { sessionSlug: string } }
);

export type RealtimeState = "connecting" | "live" | "reconnecting" | "unavailable" | "denied";
