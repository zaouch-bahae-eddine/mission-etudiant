import { io } from "socket.io-client";
import { defineStore } from "pinia";
import { computed, markRaw, onScopeDispose, ref, watch } from "vue";
import { useSessionStore } from "./stores/session";

export type Conversation = {
  id: string;
  missionId: string;
  missionTitle: string;
  missionCategoryId?: number | null;
  missionDescription: string;
  missionLocation: string;
  missionDatetime: string;
  missionPrice: string;
  missionAvailable: boolean;
  recipientId: string | null;
  recipientName: string;
  recipientHasPublicProfile: boolean;
  recipientAvatarUrl: string | null;
  recipientLastReadMessageId: string | null;
  lastReadMessageId: string | null;
  unreadCount: number;
  lastMessage?: ChatMessage | null;
};

export type ReadReceipt = { conversationId: string; messageId: string; userId: string };
export type SharedLocation = { latitude: number; longitude: number };

export function locationMapUrl({ latitude, longitude }: SharedLocation) {
  const query = encodeURIComponent(`${latitude},${longitude}`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  createdAt: string;
  content: string
    | { missionId: string; jobStudentShareObjectMission: true; text?: string }
    | { type: "photo"; url: string | null; text?: string }
    | (SharedLocation & { type: "location"; text?: string });
};

export type ConversationList = { userId: string; conversations: Conversation[]; nextCursor: string | null };

export function compareMessagingIds(a: string, b: string) {
  return a.length - b.length || a.localeCompare(b);
}

export function mergeConversations(current: Conversation[], incoming: Conversation[] = []) {
  const rows = new Map(current.map((conversation) => [conversation.id, conversation]));
  for (const conversation of incoming) {
    if (!rows.has(conversation.id)) rows.set(conversation.id, conversation);
  }
  return [...rows.values()].sort((a, b) =>
    compareMessagingIds(b.lastMessage?.id ?? "0", a.lastMessage?.id ?? "0")
    || compareMessagingIds(b.id, a.id),
  );
}
type ConversationFilters = { conversationId?: string; recipientId?: string; missionIds?: string[]; search?: string; unreadOnly?: boolean };

type Requests = {
  "conversation:list": [ConversationFilters & { cursor?: string }, ConversationList];
  "conversation:start": [{ missionId: string; recipientId?: string; content?: string }, { conversation: { id: string } }];
  "message:send": [{ conversationId: string; content?: string; photo?: ArrayBuffer; location?: SharedLocation }, { message: ChatMessage }];
  "message:history": [{ conversationId: string; cursor?: string; limit: number }, { messages: ChatMessage[]; nextCursor: string | null }];
  "message:read": [{ conversationId: string; messageId: string }, { ok: true }];
  "message:unread": [Record<string, never>, { count: number; userId: string }];
};

const useMessagingConnection = defineStore("messagingConnection", () => {
  const session = useSessionStore();
  const connected = ref(false);
  const connectionError = ref("");
  const socket = io(`${import.meta.env.VITE_MESSAGING_ORIGIN || window.location.origin}/messaging`, {
    autoConnect: false,
    auth: (callback) => callback({ token: session.session?.accessToken }),
    timeout: 5000,
  });
  const clients = new Set<symbol>();
  let recovering = false;
  let retriedAuthentication = false;

  function acquire(client: symbol) {
    clients.add(client);
    if (socket.active || recovering) return;
    retriedAuthentication = false;
    connectionError.value = "";
    socket.connect();
  }

  async function recover() {
    if (!clients.size || recovering || !session.session) return;
    const account = session.session;
    recovering = true;
    try {
      const response = await session.fetchAuthenticated("api/users/me");
      if (!response?.ok) throw new Error();
      if (clients.size && session.session === account) socket.connect();
    } catch {
      if (clients.size && session.session === account) connectionError.value = "Impossible de rétablir la connexion à la messagerie.";
    } finally {
      if (session.session === account) recovering = false;
    }
  }

  socket.on("connect", () => {
    retriedAuthentication = false;
    connectionError.value = "";
    connected.value = true;
  });
  socket.on("disconnect", (reason) => {
    connected.value = false;
    if (reason === "io server disconnect") void recover();
  });
  socket.on("connect_error", (error) => {
    if (error.message === "UNAUTHORIZED" && !retriedAuthentication) {
      retriedAuthentication = true;
      void recover();
    } else {
      connectionError.value = "Connexion à la messagerie indisponible.";
    }
  });
  const close = () => {
    clients.clear();
    connectionError.value = "";
    recovering = false;
    retriedAuthentication = false;
    socket.disconnect();
  };
  watch(() => session.session, close, { flush: "sync" });
  onScopeDispose(close);

  function release(client: symbol) {
    if (clients.delete(client) && !clients.size) close();
  }

  return { socket: markRaw(socket), connected, connectionError, acquire, release };
});

export function useMessagingSocket() {
  const session = useSessionStore();
  const shared = useMessagingConnection();
  const { socket } = shared;
  const client = Symbol();
  const active = ref(false);
  const connected = computed(() => active.value && shared.connected);
  const connectionError = computed(() => active.value ? shared.connectionError : "");

  function connect() {
    if (!session.session) return;
    shared.acquire(client);
    active.value = true;
  }

  function close() {
    active.value = false;
    shared.release(client);
  }

  watch(() => session.session, close, { flush: "sync" });
  onScopeDispose(close);

  function on<T>(event: string, handler: (data: T) => void) {
    const listener = (data: T) => {
      if (active.value) handler(data);
    };
    socket.on(event, listener);
    onScopeDispose(() => socket.off(event, listener));
  }

  async function request<Event extends keyof Requests>(event: Event, data: Requests[Event][0]): Promise<Requests[Event][1]> {
    if (!connected.value) throw new Error("La messagerie est déconnectée.");
    const account = session.session;
    const timeout = event === "message:send" && "photo" in data && data.photo ? 20000 : 7000;
    const result = await socket.timeout(timeout).emitWithAck(event, data);
    if (!active.value || session.session !== account) throw new Error("La session de messagerie a changé.");
    if (!result || result.error) throw new Error(result?.error || "La messagerie est indisponible.");
    return result;
  }

  async function listMatchingConversations(filters: ConversationFilters, isCurrent: () => boolean) {
    const conversations = new Map<string, Conversation>();
    let cursor: string | undefined;
    let userId = "";
    do {
      const page = await request("conversation:list", { ...filters, cursor });
      userId = page.userId;
      for (const conversation of page.conversations) conversations.set(conversation.id, conversation);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && isCurrent());
    return { userId, conversations: [...conversations.values()] };
  }

  return { on, emit: socket.emit.bind(socket), connected, connectionError, connect, close, request, listMatchingConversations };
}
