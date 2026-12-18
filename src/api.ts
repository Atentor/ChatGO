import type {
  AttachmentKind, Attendance, AttendanceDirectory, AttendanceHistory, AttendanceRoute, AuthSession,
  ConversationAttendance, CursorPage, ListPage, PresenceState, SendMessage, WhatsAppConversation,
  WhatsAppMessage, WhatsAppSession,
} from "./contracts";

const sessionKey = "chatgo.session.v1";
const apiRoot = "/api";

interface LoginInput {
  email: string;
  password: string;
  planToken?: string;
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
      cache: "no-store", credentials: "omit", redirect: "error",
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
  if (session.planToken) headers.set("X-Token", session.planToken);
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

export class RestGoApi {
  private current = readStoredSession();
  private generation = 0;
  private sessionListeners = new Set<(session: AuthSession | null) => void>();
  private refreshing?: { token: string; exchange: Promise<AuthSession> };

  get session(): AuthSession | null {
    return this.current;
  }

  subscribeSession(listener: (session: AuthSession | null) => void): () => void {
    this.sessionListeners.add(listener);
    return () => { this.sessionListeners.delete(listener); };
  }

  private setSession(session: AuthSession | null): void {
    this.current = session;
    try {
      if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
      else sessionStorage.removeItem(sessionKey);
    } catch {
      // Mantém a sessão em memória se o navegador bloquear o armazenamento.
    }
    for (const listener of this.sessionListeners) listener(session);
  }

  private assertSession(generation: number): void {
    if (generation !== this.generation) throw new DOMException("A sessão foi alterada.", "AbortError");
  }

  async login({ email, password, planToken }: LoginInput, signal?: AbortSignal): Promise<AuthSession> {
    const generation = ++this.generation;
    const response = await checkedResponse("/auth/token", {
      method: "POST", body: { email: email.trim(), password, remember: false }, signal,
    });
    const credentials = await json<AuthSession>(response);
    this.assertSession(generation);
    const session = { ...credentials, planToken: planToken?.trim() || undefined };
    this.setSession(session);
    return session;
  }

  private exchangeRefreshToken(session: AuthSession): Promise<AuthSession> {
    if (this.refreshing?.token === session.refreshToken) return this.refreshing.exchange;
    const exchange = checkedResponse("/auth/refresh", {
      method: "POST", body: { refreshToken: session.refreshToken },
    }).then(async (response) => ({ ...await json<AuthSession>(response), planToken: session.planToken }));
    this.refreshing = { token: session.refreshToken, exchange };
    const finish = () => {
      if (this.refreshing?.exchange === exchange) this.refreshing = undefined;
    };
    void exchange.then(finish, finish);
    return exchange;
  }

  private async refresh(previous: AuthSession, generation: number): Promise<AuthSession> {
    this.assertSession(generation);
    if (this.current && this.current !== previous) return this.current;
    if (isExpired(previous.refreshExpiresAt)) {
      this.generation++;
      this.setSession(null);
      throw expiredSession();
    }
    try {
      const session = await this.exchangeRefreshToken(previous);
      this.assertSession(generation);
      if (this.current === previous) this.setSession(session);
      return session;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && generation === this.generation) {
        if (this.current && this.current !== previous) return this.current;
        this.generation++;
        this.setSession(null);
        throw expiredSession();
      }
      throw error;
    }
  }

  async logout(): Promise<void> {
    const session = this.current;
    this.generation++;
    this.setSession(null);
    if (!session) return;
    let credential = session;
    if (isExpired(session.expiresAt, 1_000) && !isExpired(session.refreshExpiresAt)) {
      try {
        credential = await this.exchangeRefreshToken(session);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return;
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
    if (error.status !== 401 || error.code === "plan_validation_failed") throw error;
    options.signal?.throwIfAborted();
    session = await this.refresh(session, generation);
    response = await send(session);
    this.assertSession(generation);
    if (response.ok) return response;
    error = await errorFrom(response);
    if (error.status === 401 && error.code !== "plan_validation_failed" && this.current === session) {
      this.generation++;
      this.setSession(null);
      throw expiredSession();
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

  messages(slug: string, chatJid: string, options: CursorOptions = {}, signal?: AbortSignal): Promise<CursorPage<WhatsAppMessage>> {
    const path = query(whatsapp(slug, "/messages"), { chatJid, before: options.before, limit: options.limit });
    return this.read(path, { signal });
  }

  sendMessage(slug: string, input: SendMessage, signal?: AbortSignal): Promise<WhatsAppMessage> {
    const { chatJid, file, text = "", replyToMessageId, idempotencyKey } = input;
    const kind = input.kind ?? (file ? attachmentKind(file) : "text");
    let body: FormData | object = { chatJid, kind, text, replyToMessageId };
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
