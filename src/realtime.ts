import { ApiError, type RestGoApi } from "./api";
import type { RealtimeEvent, RealtimeState } from "./contracts";

interface RealtimeCallbacks {
  onState?: (state: RealtimeState) => void;
  onSubscribed?: () => void;
  onEvent: (event: RealtimeEvent) => void;
}

const supportedEvents: ReadonlySet<string> = new Set<RealtimeEvent["event"]>([
  "whatsapp.message.received", "whatsapp.message.sent", "whatsapp.message.updated",
  "whatsapp.message.deleted", "whatsapp.message.delivered", "whatsapp.message.read",
  "whatsapp.chat.typing", "whatsapp.chat.recording", "whatsapp.chat.paused",
  "whatsapp.presence.updated", "whatsapp.instance.connected", "whatsapp.instance.disconnected",
  "whatsapp.attendance.updated",
]);

function decodeFrame(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function isApplicationEvent(frame: Record<string, unknown>, channel: string): boolean {
  return frame.channel === channel && frame.version === 1 && typeof frame.id === "string"
    && typeof frame.event === "string" && supportedEvents.has(frame.event)
    && typeof frame.timestamp === "string" && frame.data !== null && typeof frame.data === "object";
}

export function watchWhatsAppSession(api: RestGoApi, slug: string, callbacks: RealtimeCallbacks): () => void {
  const channel = `whatsapp:${slug}`;
  const lifecycle = new AbortController();
  const seen = new Set<string>();
  let socket: WebSocket | undefined;
  let retry: number | undefined;
  let attempts = 0;
  let state: RealtimeState | undefined;

  function updateState(next: RealtimeState) {
    if (!lifecycle.signal.aborted && next !== state) {
      state = next;
      callbacks.onState?.(next);
    }
  }

  function scheduleReconnect(next: "unavailable" | "reconnecting", retryAfter?: number) {
    if (lifecycle.signal.aborted) return;
    updateState(next);
    const backoff = Math.min(30_000, 1_000 * 2 ** Math.min(attempts++, 5));
    const jitter = backoff * (0.5 + Math.random() * 0.5);
    const minimum = next === "unavailable" ? 5_000 : 0;
    retry = window.setTimeout(() => { void connect(); }, Math.max(jitter, minimum, (retryAfter ?? 0) * 1_000));
  }

  async function connect() {
    if (lifecycle.signal.aborted) return;
    if (!state) updateState("connecting");
    try {
      const { ticket } = await api.realtimeTicket(lifecycle.signal);
      if (lifecycle.signal.aborted) return;
      if (!ticket) throw new ApiError("O RestGo não retornou um ticket para o WebSocket.", 502);
      const accessExpiresAt = Date.parse(api.session?.expiresAt ?? "");
      socket = new WebSocket(api.realtimeUrl(ticket));
      listen(socket, accessExpiresAt);
    } catch (error) {
      if (lifecycle.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        updateState("denied");
        return;
      }
      scheduleReconnect("unavailable", error instanceof ApiError ? error.retryAfter : undefined);
    }
  }

  function listen(connection: WebSocket, accessExpiresAt: number) {
    const requestId = "chatgo-subscribe";
    const pingId = "chatgo-heartbeat";
    let subscribed = false;
    let denied = false;
    let awaitingPong = false;
    let heartbeat: number | undefined;
    const deadline = window.setTimeout(() => connection.close(), 10_000);
    connection.addEventListener("open", () => {
      if (lifecycle.signal.aborted) return;
      connection.send(JSON.stringify({ action: "subscribe", request_id: requestId, channel }));
    });
    connection.addEventListener("message", (message) => {
      if (lifecycle.signal.aborted) return;
      const frame = decodeFrame(message.data);
      if (!frame) return;
      if (!subscribed && frame.request_id === requestId) {
        if (frame.event === "realtime.subscribed" && frame.channel === channel) {
          subscribed = true;
          attempts = 0;
          window.clearTimeout(deadline);
          heartbeat = window.setInterval(() => {
            if (lifecycle.signal.aborted || connection.readyState !== WebSocket.OPEN) return;
            if (awaitingPong) {
              updateState("reconnecting");
              connection.close();
              return;
            }
            awaitingPong = true;
            connection.send(JSON.stringify({ action: "ping", request_id: pingId }));
          }, 20_000);
          updateState("live");
          callbacks.onSubscribed?.();
        } else if (frame.event === "realtime.error") {
          denied = frame.code === "channel_forbidden";
          connection.close();
        }
        return;
      }
      if (frame.event === "realtime.pong" && frame.request_id === pingId) {
        awaitingPong = false;
        return;
      }
      if (!subscribed || !isApplicationEvent(frame, channel)) return;
      const event = frame as unknown as RealtimeEvent;
      if (seen.has(event.id)) return;
      seen.add(event.id);
      if (seen.size > 1_000) {
        const oldest = seen.values().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      callbacks.onEvent(event);
    });
    connection.addEventListener("close", ({ code }) => {
      window.clearTimeout(deadline);
      window.clearInterval(heartbeat);
      if (socket === connection) socket = undefined;
      if (lifecycle.signal.aborted) return;
      if (denied || (code === 4003 && accessExpiresAt > Date.now() + 2_000)) {
        updateState("denied");
        return;
      }
      scheduleReconnect(subscribed ? "reconnecting" : "unavailable");
    });
  }

  void connect();
  return () => {
    lifecycle.abort();
    window.clearTimeout(retry);
    socket?.close();
  };
}
