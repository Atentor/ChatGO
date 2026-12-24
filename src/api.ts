import { closeAccountNotifications } from "./browserNotifications";
import type {
  AttachmentKind, Attendance, AttendanceDirectory, AttendanceHistory, AttendanceRoute, AuthSession, AuthUser,
  ConversationAttendance, CursorPage, ListPage, PresenceState, SendMessage, WhatsAppConversation,
  SavedContact, WhatsAppMessage, WhatsAppSession, ChatGoAccount,
} from "./contracts";

const sessionKey = "chatgo.session.v1";
const apiRoot = "/api";
const browserSessionHeaders = { "X-ChatGO-Session": "cookie" };

type BrowserSessionEvent = { action: "login" | "logout"; id: string };

function withBrowserSessionLock<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(sessionKey, operation) : operation();
}

function browserSessionRequest(session?: AuthSession): RequestOptions {
  const headers = new Headers(browserSessionHeaders);
  if (session?.browserSessionId) headers.set("X-ChatGO-Session-ID", session.browserSessionId);
  return { method: "POST", headers, browserSession: true };
}

interface LoginInput {
  email: string;
  password: string;
}

interface ListOptions {
  page?: number;
  pageSize?: number;
  q?: string;
  assignment?: "mine" | "queue";
}

interface CursorOptions {
  before?: number;
  limit?: number;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  headers?: HeadersInit;
  body?: unknown;
  signal?: AbortSignal;
  timeout?: number;
  browserSession?: boolean;
}

const translatedErrors: Readonly<Record<string, string>> = {
  "invalid email or password": "E-mail ou senha incorretos.",
  "invalid or expired refresh token": "A sessão expirou. Entre novamente.",
  "authentication required": "A sessão expirou. Entre novamente.",
  "authentication is temporarily unavailable": "O login está temporariamente indisponível.",
  "JWT authentication is not configured": "O login por usuário precisa estar habilitado no RestGo.",
  "too many authentication requests; try again shortly": "Muitas tentativas de login. Aguarde um momento e tente novamente.",
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly data?: unknown,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function query(path: string, values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return params.size ? `${path}?${params}` : path;
}

function listQuery(path: string, options: ListOptions): string {
  return query(path, {
    page: options.page ?? 1, page_size: options.pageSize ?? 50,
    q: options.q?.trim(), assignment: options.assignment,
  });
}

function whatsapp(slug: string, path: string): string {
  return `/whatsapp/${encodeURIComponent(slug)}${path}`;
}

function readStoredSession(): AuthSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) ?? "null") as AuthSession | null;
    if (value?.token && value.refreshToken && value.user?.id && Date.parse(value.refreshExpiresAt) > Date.now()) {
      if ("planToken" in value) {
        delete value.planToken;
        sessionStorage.setItem(sessionKey, JSON.stringify(value));
      }
      return value;
    }
    sessionStorage.removeItem(sessionKey);
  } catch {
    // Ainda é possível autenticar nesta aba quando o armazenamento está indisponível.
  }
  return null;
}

function isExpired(expiresAt: string, buffer = 0): boolean {
  return !(Date.parse(expiresAt) > Date.now() + buffer);
}

async function errorFrom(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => null) as {
    code?: string; error?: unknown; data?: unknown;
  } | null;
  const detail = typeof body?.error === "string" ? body.error : "";
  const retryHeader = response.headers.get("Retry-After");
  const retryAfter = retryHeader && Number.isFinite(Number(retryHeader)) ? Number(retryHeader) : undefined;
  const message = translatedErrors[detail] || detail || `O RestGo respondeu com HTTP ${response.status}.`;
  return new ApiError(message, response.status, body?.code, body?.data, retryAfter);
}

async function json<T>(response: Response): Promise<T> {
  try {
    return await response.json() as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("O RestGo retornou uma resposta inválida.", response.status, "invalid_response");
  }
}

async function fetchResponse(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  const timeout = AbortSignal.timeout(options.timeout ?? 15_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }
  try {
    return await fetch(`${apiRoot}${path}`, {
      method: options.method ?? "GET", headers, body, signal,
      cache: "no-store", credentials: options.browserSession ? "same-origin" : "omit", redirect: "error",
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) throw new ApiError("O RestGo demorou a responder. Tente novamente.", 0, "timeout");
    throw new ApiError("Não foi possível conectar ao RestGo. Confira sua conexão.", 0, "network");
  }
}

async function checkedResponse(path: string, options?: RequestOptions): Promise<Response> {
  const response = await fetchResponse(path, options);
  if (!response.ok) throw await errorFrom(response);
  return response;
}

function headersFor(session: AuthSession, extras?: HeadersInit): Headers {
  const headers = new Headers(extras);
  headers.set("Authorization", `Bearer ${session.token}`);
  return headers;
}

function expiredSession(): ApiError {
  return new ApiError("Sua sessão expirou. Entre novamente.", 401, "session_expired");
}

export function attachmentKind(file: File): AttachmentKind {
  switch (file.type) {
    case "image/jpeg":
    case "image/png": return "image";
    case "video/mp4": return "video";
    case "audio/mpeg":
    case "audio/mp4":
    case "audio/ogg": return "audio";
    case "image/webp": return "sticker";
    default: return "document";
  }
}

export interface ContactPhoto { url: string | null; retryAt?: number }

interface ContactPhotoEntry { photo: Promise<ContactPhoto>; result?: ContactPhoto; expiresAt: number }

export class RestGoApi {
  private current = readStoredSession();
  private sessionEndMessage = "";
  private generation = 0;
  private profileCheck = 0;
  private lastAppliedProfile = 0;
  private sessionListeners = new Set<(session: AuthSession | null) => void>();
  private refreshing?: { token: string; exchange: Promise<AuthSession> };
  private contactAvatars = new Map<string, ContactPhotoEntry>();
  private browserSessionEvents = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(sessionKey);

  constructor() {
    this.browserSessionEvents?.addEventListener("message", ({ data }: MessageEvent<BrowserSessionEvent>) => {
      const currentId = this.current?.browserSessionId;
      if (currentId && data?.id && (data.action === "login" ? currentId !== data.id : currentId === data.id)) {
        this.generation++;
        this.setSession(null);
      }
    });
  }

  get session(): AuthSession | null {
    return this.current;
  }

  get endedSessionMessage(): string {
    return this.sessionEndMessage;
  }

  subscribeSession(listener: (session: AuthSession | null) => void): () => void {
    this.sessionListeners.add(listener);
    return () => { this.sessionListeners.delete(listener); };
  }

  private setSession(session: AuthSession | null): void {
    const previousUser = this.current?.user.id;
    if (previousUser && previousUser !== session?.user.id) void closeAccountNotifications(previousUser).catch(() => {});
    if (!session || this.current?.user.id !== session.user.id) this.contactAvatars.clear();
    this.current = session;
    try {
      if (previousUser && previousUser !== session?.user.id) sessionStorage.removeItem(`chatgo.notifications.history.${previousUser}`);
      if (session?.refreshToken) sessionStorage.setItem(sessionKey, JSON.stringify(session));
      else sessionStorage.removeItem(sessionKey);
    } catch {
      // Mantém a sessão em memória se o navegador bloquear o armazenamento.
    }
    for (const listener of this.sessionListeners) listener(session);
  }

  private assertSession(generation: number): void {
    if (generation !== this.generation) throw new DOMException("A sessão foi alterada.", "AbortError");
  }

  private endSession(error: ApiError): void {
    this.sessionEndMessage = error.code === "attendant_required" ? error.message
      : "Sua sessão expirou ou seu acesso de atendente foi encerrado. Entre novamente.";
    this.generation++;
    this.setSession(null);
  }

  async registerAccount(input: {
    role: 'owner' | 'attendant'; email: string; password: string; fullName: string;
    companyName?: string; inviteCode?: string;
  }, planToken?: string): Promise<ChatGoAccount> {
    const response = await checkedResponse("/whatsapp/chatgo/register", {
      method: "POST", body: input, headers: planToken ? { "X-Token": planToken } : undefined,
    });
    return (await json<{ data: ChatGoAccount }>(response)).data;
  }

  async acceptInvitation(email: string, password: string, inviteCode: string): Promise<void> {
    await checkedResponse("/whatsapp/chatgo/accept", { method: "POST", body: { email, password, inviteCode } });
  }

  async resendCompanyConfirmation(email: string): Promise<void> {
    await checkedResponse("/whatsapp/chatgo/confirmation", { method: "POST", body: { email } });
  }

  async createInvitation(email: string, departmentIds: number[]): Promise<{ inviteCode: string; expiresAt: string }> {
    return this.data("/whatsapp/chatgo/invitations", { method: "POST", body: { email, departmentIds } });
  }

  async replaceCompanyPlan(token: string): Promise<void> {
    await this.request("/whatsapp/chatgo/plan", { method: "PUT", headers: { "X-Token": token } });
  }

  async createCompanyChannel(name: string, slug: string): Promise<void> {
    await this.request("/whatsapp/master/sessions", { method: "POST", body: { name, slug } });
  }

  private async companyAccount(credentials: AuthSession, signal?: AbortSignal): Promise<ChatGoAccount> {
    const response = await fetchResponse("/whatsapp/chatgo/account", {
      headers: { Authorization: `Bearer ${credentials.token}` }, signal,
    });
    if (response.status === 404 || response.status === 405) return { role: 'legacy', status: 'active' };
    if (!response.ok) throw await errorFrom(response);
    const { data } = await json<{ data: ChatGoAccount }>(response);
    if (!data || !['owner', 'attendant', 'legacy'].includes(data.role) || data.status !== 'active') {
      throw new ApiError("O RestGo retornou um vínculo de empresa inválido.", 200, "invalid_response");
    }
    return data;
  }

  async restoreSession(): Promise<void> {
    if (this.current || !window.isSecureContext) return;
    const generation = this.generation;
    await withBrowserSessionLock(async () => {
      if (this.current || generation !== this.generation) return;
      try {
        const response = await checkedResponse("/auth/refresh", {
          ...browserSessionRequest(), body: {},
        });
        const session = await json<AuthSession>(response);
        if (generation === this.generation) this.setSession(session);
      } catch (error) {
        // Versões anteriores do RestGo respondem 400 a um refresh sem token no JSON.
        if (error instanceof ApiError && (error.status === 400 || error.status === 401 || error.status === 404 ||
          error.code === "attendant_required" || error.code === "email_confirmation_required")) return;
        throw error;
      }
    });
  }

  login(input: LoginInput, signal?: AbortSignal): Promise<AuthSession> {
    return withBrowserSessionLock(() => this.signIn(input, signal));
  }

  private async signIn({ email, password }: LoginInput, signal?: AbortSignal): Promise<AuthSession> {
    const generation = ++this.generation;
    const response = await fetchResponse("/auth/attendant/token", {
      method: "POST", body: { email: email.trim(), password, remember: false }, signal,
      ...(window.isSecureContext && browserSessionRequest()),
    });
    if (!response.ok) {
      const error = await errorFrom(response);
      if (error.status === 404 || (error.status === 401 && error.message === translatedErrors["authentication required"])) {
        throw new ApiError("O RestGo não disponibilizou o login de atendentes. Confira se a rota /auth/attendant/token está publicada.", error.status);
      }
      throw error;
    }
    const credentials = await json<AuthSession>(response);
    if (credentials.browserSessionId) {
      this.browserSessionEvents?.postMessage({ action: "login", id: credentials.browserSessionId } satisfies BrowserSessionEvent);
    }
    const account = await this.companyAccount(credentials, signal);
    this.assertSession(generation);
    const session = { ...credentials, account };
    this.sessionEndMessage = "";
    this.setSession(session);
    return session;
  }

  private exchangeRefreshToken(session: AuthSession): Promise<AuthSession> {
    const key = session.refreshToken ?? session.token;
    if (this.refreshing?.token === key) return this.refreshing.exchange;
    const exchange = session.refreshToken
      ? checkedResponse("/auth/refresh", { method: "POST", body: { refreshToken: session.refreshToken } })
          .then(async (response) => ({ ...await json<AuthSession>(response), account: session.account }))
      : withBrowserSessionLock(async () => {
          if (this.current?.token !== session.token) throw expiredSession();
          const response = await checkedResponse("/auth/refresh", {
            ...browserSessionRequest(session), body: {},
          });
          const credentials = await json<AuthSession>(response);
          if (credentials.user.id !== session.user.id) throw expiredSession();
          return { ...credentials, account: session.account };
        });
    this.refreshing = { token: key, exchange };
    const finish = () => {
      if (this.refreshing?.exchange === exchange) this.refreshing = undefined;
    };
    void exchange.then(finish, finish);
    return exchange;
  }

  private async refresh(previous: AuthSession, generation: number): Promise<AuthSession> {
    this.assertSession(generation);
    const version = previous.refreshToken ?? previous.token;
    if (this.current && (this.current.refreshToken ?? this.current.token) !== version) return this.current;
    if (previous.refreshToken && isExpired(previous.refreshExpiresAt)) {
      const error = expiredSession();
      this.endSession(error);
      throw error;
    }
    try {
      const session = await this.exchangeRefreshToken(previous);
      this.assertSession(generation);
      if (this.current && (this.current.refreshToken ?? this.current.token) === version) this.setSession(session);
      return session;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.code === "attendant_required") && generation === this.generation) {
        if (this.current && (this.current.refreshToken ?? this.current.token) !== version) return this.current;
        this.endSession(error);
      }
      throw error;
    }
  }

  async logout(): Promise<void> {
    const session = this.current;
    const browserSessionId = session?.browserSessionId;
    if (session && browserSessionId) {
      await withBrowserSessionLock(async () => {
        if (this.current?.browserSessionId !== browserSessionId) return;
        const response = await fetchResponse("/auth/logout", browserSessionRequest(session));
        if (!response.ok && response.status !== 401) throw await errorFrom(response);
        this.generation++;
        this.sessionEndMessage = "";
        this.setSession(null);
        if (response.ok) {
          this.browserSessionEvents?.postMessage({ action: "logout", id: browserSessionId } satisfies BrowserSessionEvent);
        }
      });
      return;
    }
    this.generation++;
    this.sessionEndMessage = "";
    this.setSession(null);
    if (!session) return;
    let credential = session;
    if (isExpired(session.expiresAt, 1_000) && !isExpired(session.refreshExpiresAt)) {
      try {
        credential = await this.exchangeRefreshToken(session);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.code === "attendant_required")) return;
        throw error;
      }
    }
    const response = await fetchResponse("/auth/logout", {
      method: "POST", headers: headersFor(credential),
    });
    if (response.status !== 401 && !response.ok) throw await errorFrom(response);
  }

  private async request(path: string, options: RequestOptions = {}): Promise<Response> {
    const generation = this.generation;
    let session = this.current;
    if (!session) throw expiredSession();
    options.signal?.throwIfAborted();
    if (isExpired(session.expiresAt, 1_000)) session = await this.refresh(session, generation);
    const send = (credentials: AuthSession) => fetchResponse(path, {
      ...options, headers: headersFor(credentials, options.headers),
    });
    let response = await send(session);
    this.assertSession(generation);
    if (response.ok) return response;
    let error = await errorFrom(response);
    this.assertSession(generation);
    if (error.code === "attendant_required") {
      this.endSession(error);
      throw error;
    }
    if (error.status !== 401 || error.code === "plan_validation_failed") throw error;
    options.signal?.throwIfAborted();
    session = await this.refresh(session, generation);
    response = await send(session);
    this.assertSession(generation);
    if (response.ok) return response;
    error = await errorFrom(response);
    this.assertSession(generation);
    if (error.code === "attendant_required" ||
        (error.status === 401 && error.code !== "plan_validation_failed" && this.current?.token === session.token)) {
      this.endSession(error);
    }
    throw error;
  }

  private async read<T>(path: string, options?: RequestOptions): Promise<T> {
    const generation = this.generation;
    const value = await json<T>(await this.request(path, options));
    this.assertSession(generation);
    return value;
  }

  private async data<T>(path: string, options?: RequestOptions): Promise<T> {
    return (await this.read<{ data: T }>(path, options)).data;
  }

  masterRequest<T>(resource: string, options?: RequestOptions): Promise<T> {
    return this.read<T>(`/whatsapp/master/${resource}`, options);
  }

  async pushPublicKey(signal?: AbortSignal): Promise<string> {
    const { publicKey } = await this.data<{ publicKey: string }>("/whatsapp/notifications/key", { signal });
    return publicKey;
  }

  async savePushSubscription(slug: string, subscription: PushSubscriptionJSON,
    preferences: { messages: boolean; queue: boolean }, signal?: AbortSignal): Promise<void> {
    await this.request(whatsapp(slug, "/notifications/subscription"), {
      method: "PUT", body: { subscription, messages: preferences.messages, queue: preferences.queue }, signal,
    });
  }

  async removePushSubscription(slug: string, endpoint: string, signal?: AbortSignal): Promise<void> {
    await this.request(whatsapp(slug, "/notifications/subscription"), {
      method: "DELETE", body: { endpoint }, signal,
    });
  }

  async masterPairingQR(slug: string, signal: AbortSignal): Promise<Blob> {
    const response = await this.request(`/whatsapp/master/sessions/${encodeURIComponent(slug)}/qr`, { signal });
    const image = await response.blob();
    if (image.type !== "image/png" || !image.size) {
      throw new ApiError("O RestGo retornou um QR Code inválido.", response.status, "invalid_response");
    }
    return image;
  }

  async validateAttendantSession(signal?: AbortSignal): Promise<void> {
    const generation = this.generation;
    const check = ++this.profileCheck;
    const token = this.current?.token;
    const applyRole = (isMaster: boolean) => {
      const current = this.current;
      if (this.generation !== generation || !current || check < this.lastAppliedProfile) return;
      this.lastAppliedProfile = check;
      if (current.user.isMaster !== isMaster) {
        this.setSession({ ...current, user: { ...current.user, isMaster } });
      }
    };
    try {
      // Sessões salvas por uma versão anterior ainda não conhecem o vínculo empresarial.
      if (this.current && !this.current.account) {
        let credentials = this.current;
        if (isExpired(credentials.expiresAt, 1_000)) credentials = await this.refresh(credentials, generation);
        const account = await this.companyAccount(credentials, signal);
        this.assertSession(generation);
        if (this.current) this.setSession({ ...this.current, account });
      }
      let isMaster: boolean | undefined;
      try {
        const { user } = await this.read<{ user: AuthUser }>("/auth/session", { signal });
        if (!user || user.id !== this.current?.user.id) {
          throw new ApiError("O RestGo retornou um perfil de sessão inválido.", 200, "invalid_response");
        }
        if (typeof user.isMaster === "boolean") isMaster = user.isMaster;
      } catch (error) {
        if (!(error instanceof ApiError && (error.status === 404 || error.status === 405))) throw error;
      }
      // Versões anteriores não identificam a sessão de atendente no perfil.
      if (isMaster === undefined) await this.request("/auth/attendant/session", { signal });
      signal?.throwIfAborted();
      this.assertSession(generation);
      // Uma renovação concorrente já trouxe o perfil junto das novas credenciais.
      if (this.current?.token === token) applyRole(isMaster === true);
    } catch (error) {
      if (!signal?.aborted) applyRole(false);
      throw error;
    }
  }

  sessions(signal?: AbortSignal): Promise<WhatsAppSession[]> {
    return this.data("/whatsapp/sessions", { signal });
  }

  attendance(slug: string, options: ListOptions = {}, signal?: AbortSignal): Promise<ListPage<Attendance>> {
    return this.read(listQuery(whatsapp(slug, "/attendance"), options), { signal });
  }

  history(slug: string, options: ListOptions = {}, signal?: AbortSignal): Promise<ListPage<AttendanceHistory>> {
    return this.read(listQuery(whatsapp(slug, "/attendance/history"), options), { signal });
  }

  directory(slug: string, signal?: AbortSignal): Promise<AttendanceDirectory> {
    return this.data(whatsapp(slug, "/attendance/directory"), { signal });
  }

  attendanceStatus(slug: string, chatJid: string, signal?: AbortSignal): Promise<ConversationAttendance> {
    return this.data(query(whatsapp(slug, "/attendance/status"), { chatJid }), { signal });
  }

  routeAttendance(slug: string, body: AttendanceRoute, signal?: AbortSignal): Promise<ConversationAttendance> {
    return this.data(whatsapp(slug, "/attendance"), { method: "PUT", body, signal });
  }

  async claimAttendance(slug: string, id: number, openedAt?: string, signal?: AbortSignal): Promise<void> {
    const path = query(whatsapp(slug, `/attendance/${id}/claim`), { openedAt });
    await this.request(path, { method: "POST", signal });
  }

  async closeAttendance(slug: string, id: number, openedAt?: string, signal?: AbortSignal): Promise<void> {
    const path = query(whatsapp(slug, `/attendance/${id}`), { openedAt });
    await this.request(path, { method: "DELETE", signal });
  }

  conversations(slug: string, options: CursorOptions = {}, signal?: AbortSignal): Promise<CursorPage<WhatsAppConversation>> {
    return this.read(query(whatsapp(slug, "/conversations"), { before: options.before, limit: options.limit }), { signal });
  }

  message(slug: string, id: number, signal?: AbortSignal): Promise<WhatsAppMessage> {
    return this.data(whatsapp(slug, `/messages/${id}`), { signal });
  }

  messages(slug: string, chatJid: string, options: CursorOptions = {}, signal?: AbortSignal): Promise<CursorPage<WhatsAppMessage>> {
    const path = query(whatsapp(slug, "/messages"), { chatJid, before: options.before, limit: options.limit });
    return this.read(path, { signal });
  }

  sendMessage(slug: string, input: SendMessage, signal?: AbortSignal): Promise<WhatsAppMessage> {
    const { chatJid, file, text = "", replyToMessageId, reactionToMessageId, idempotencyKey } = input;
    const kind = input.kind ?? (reactionToMessageId ? "reaction" : file ? attachmentKind(file) : "text");
    let body: FormData | object = { chatJid, kind, text, replyToMessageId, reactionToMessageId };
    if (file) {
      const form = new FormData();
      form.set("chatJid", chatJid);
      form.set("kind", kind);
      if (text) form.set("text", text);
      if (replyToMessageId) form.set("replyToMessageId", String(replyToMessageId));
      form.set("file", file);
      body = form;
    }
    return this.data(whatsapp(slug, "/messages"), {
      method: "POST", body, signal, timeout: 90_000,
      headers: { "Idempotency-Key": idempotencyKey },
    });
  }

  async markRead(slug: string, id: number, signal?: AbortSignal): Promise<void> {
    await this.request(whatsapp(slug, `/messages/${id}/read`), { method: "POST", signal });
  }

  async presence(slug: string, chatJid: string, state: PresenceState, signal?: AbortSignal): Promise<void> {
    await this.request(whatsapp(slug, "/presence"), { method: "POST", body: { chatJid, state }, signal });
  }

  async media(slug: string, id: number, signal?: AbortSignal): Promise<Blob> {
    const generation = this.generation;
    const response = await this.request(whatsapp(slug, `/messages/${id}/media`), { signal, timeout: 60_000 });
    const content = await response.blob();
    this.assertSession(generation);
    return content;
  }

  async accountAvatar(path: string, signal?: AbortSignal): Promise<Blob | null> {
    if (!/^\/storage\/files\/[a-f0-9-]{36}\/download$/i.test(path)) return null;
    const generation = this.generation;
    const response = await this.request(path, { signal });
    const image = await response.blob();
    this.assertSession(generation);
    return ['image/jpeg', 'image/png', 'image/webp'].includes(image.type) ? image : null;
  }

  contactAvatar(slug: string, chatJid: string, failed?: ContactPhoto): Promise<ContactPhoto> {
    const key = `${slug}\u0000${chatJid}`;
    const cached = this.contactAvatars.get(key);
    if (cached && cached.expiresAt > Date.now() && (!failed || cached.result !== failed)) return cached.photo;

    const entry: ContactPhotoEntry = {
      expiresAt: Date.now() + 5 * 60_000,
      photo: this.data<{ avatarUrl: string | null }>(query(whatsapp(slug, "/contacts/avatar"), { chatJid }), { timeout: 8_000 })
        .then(result => ({ url: result.avatarUrl }))
        .catch(error => {
          if (error instanceof ApiError && [400, 401, 403, 404].includes(error.status)) return { url: null };
          const delay = Math.max(60, error instanceof ApiError ? error.retryAfter ?? 0 : 0);
          entry.expiresAt = Date.now() + delay * 1_000;
          return { url: cached?.result?.url ?? null, retryAt: entry.expiresAt };
        })
        .then(result => {
          entry.result = result;
          return result;
        }),
    };
    this.contactAvatars.delete(key);
    this.contactAvatars.set(key, entry);
    if (this.contactAvatars.size > 256) {
      const oldest = this.contactAvatars.keys().next().value;
      if (oldest !== undefined) this.contactAvatars.delete(oldest);
    }
    return entry.photo;
  }

  async saveContact(slug: string, name: string, phone: string, signal?: AbortSignal): Promise<void> {
    try {
      await this.request(whatsapp(slug, "/contacts"), { method: "POST", body: { name, phone }, signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 && !error.code) {
        throw new ApiError("Este RestGo ainda não disponibiliza o cadastro de contatos pelo atendimento.", 404);
      }
      throw error;
    }
  }

  listContacts(slug: string, options: CursorOptions & { q?: string } = {}, signal?: AbortSignal): Promise<CursorPage<SavedContact>> {
    const path = query(whatsapp(slug, "/contacts"), { before: options.before, limit: options.limit, q: options.q });
    return this.read(path, { signal });
  }

  async updateContact(slug: string, id: number, name: string, phone: string, signal?: AbortSignal): Promise<SavedContact> {
    return this.data(whatsapp(slug, `/contacts/${id}`), { method: "PUT", body: { name, phone }, signal });
  }

  realtimeTicket(signal?: AbortSignal): Promise<{ ticket: string; expiresAt: string }> {
    return this.read("/realtime/token", { method: "POST", signal });
  }

  realtimeUrl(ticket: string): URL {
    const url = new URL(`${apiRoot}/realtime`, window.location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("ticket", ticket);
    return url;
  }
}
