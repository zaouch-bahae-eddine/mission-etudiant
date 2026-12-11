import { defineStore } from "pinia";
import { reactive, ref, watch } from "vue";
import { compareMessagingIds as compareIds, mergeConversations, type ChatMessage, type Conversation, type ConversationList, type ReadReceipt } from "../messaging";
import { useSessionStore } from "./session";

const conversationsTtl = 45_000;

type CachedHistory = {
  messages: ChatMessage[];
  newestFetchedId: string | null;
  nextCursor: string | null;
};

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(existing.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => compareIds(a.id, b.id));
}

export const useMessagingCache = defineStore("messagingCache", () => {
  const sessionStore = useSessionStore();
  const conversations = ref<Conversation[]>();
  const userId = ref("");
  const linkedConversation = ref<Conversation>();
  const histories = reactive(new Map<string, CachedHistory>());
  const listError = ref("");
  const listCursor = ref<string | null>(null);
  const loadingMore = ref(false);
  let pageCount = 1;
  let fetchedAt = 0;
  const listRevision = ref(0);
  let pendingList: Promise<void> | undefined;

  watch(() => sessionStore.session, () => {
    conversations.value = undefined;
    userId.value = "";
    linkedConversation.value = undefined;
    histories.clear();
    listError.value = "";
    listCursor.value = null;
    loadingMore.value = false;
    pageCount = 1;
    fetchedAt = 0;
    listRevision.value++;
    pendingList = undefined;
  }, { flush: "sync" });

  function isFresh() {
    return fetchedAt !== 0 && Date.now() - fetchedAt < conversationsTtl;
  }

  function invalidateList() {
    fetchedAt = 0;
    listRevision.value++;
  }

  function refreshList(load: (cursor?: string) => Promise<ConversationList>) {
    const session = sessionStore.session;
    if (!session) return Promise.resolve();
    if (pendingList) return pendingList;
    listError.value = "";
    const refresh = async () => {
      try {
        while (sessionStore.session === session) {
          const currentRevision = listRevision.value;
          const loaded = new Map<string, Conversation>();
          let result = await load();
          for (let page = 1; ; page++) {
            for (const conversation of result.conversations) {
              if (!loaded.has(conversation.id)) loaded.set(conversation.id, conversation);
            }
            if (sessionStore.session !== session) return;
            if (currentRevision !== listRevision.value || page >= pageCount || !result.nextCursor) break;
            result = await load(result.nextCursor);
          }
          if (currentRevision !== listRevision.value) continue;

          userId.value = result.userId;
          conversations.value = mergeConversations([...loaded.values()]);
          listCursor.value = result.nextCursor;
          fetchedAt = Date.now();
          return;
        }
      } catch {
        if (sessionStore.session === session) listError.value = "Impossible de charger les conversations.";
      }
    };
    const work = refresh().finally(() => {
      if (pendingList === work) pendingList = undefined;
    });
    pendingList = work;
    return work;
  }

  async function loadMore(load: (cursor: string) => Promise<ConversationList>) {
    const session = sessionStore.session;
    const cursor = listCursor.value;
    if (!session || !cursor || loadingMore.value || pendingList) return;
    const currentRevision = listRevision.value;
    loadingMore.value = true;
    listError.value = "";
    try {
      const result = await load(cursor);
      if (sessionStore.session !== session || currentRevision !== listRevision.value || listCursor.value !== cursor) return;
      conversations.value = mergeConversations(conversations.value ?? [], result.conversations);
      listCursor.value = result.nextCursor;
      pageCount++;
    } catch {
      if (sessionStore.session === session) listError.value = "Impossible de charger les conversations suivantes.";
    } finally {
      if (sessionStore.session === session) loadingMore.value = false;
    }
  }

  function storeHistory(conversationId: string, messages: ChatMessage[], nextCursor: string | null, cursor?: string) {
    const previous = histories.get(conversationId);
    const sorted = mergeMessages([], messages.filter((message) => message.conversationId === conversationId));
    if (cursor) {
      histories.set(conversationId, {
        messages: mergeMessages(previous?.messages ?? [], sorted),
        newestFetchedId: previous?.newestFetchedId ?? null,
        nextCursor,
      });
      return;
    }

    const earliest = sorted[0]?.id;
    const latest = sorted.at(-1)?.id ?? null;
    // Drop an old segment if the latest server page no longer overlaps it.
    // Otherwise pagination would skip the missing messages between segments.
    const overlaps = !!earliest && !!previous?.newestFetchedId
      && compareIds(earliest, previous.newestFetchedId) <= 0;
    const kept = (previous?.messages ?? []).filter(({ id }) => latest === null
      ? previous?.newestFetchedId == null
      : compareIds(id, latest) > 0 || (overlaps && compareIds(id, earliest) < 0));
    const keptOlder = !!earliest && kept.some(({ id }) => compareIds(id, earliest) < 0);
    histories.set(conversationId, {
      messages: mergeMessages(kept, sorted),
      newestFetchedId: latest,
      nextCursor: keptOlder ? previous?.nextCursor ?? null : nextCursor,
    });
  }

  function receiveMessage(message: ChatMessage) {
    if (!sessionStore.session) return;
    const previous = histories.get(message.conversationId);
    histories.set(message.conversationId, {
      messages: mergeMessages(previous?.messages ?? [], [message]),
      newestFetchedId: previous?.newestFetchedId ?? null,
      nextCursor: previous?.nextCursor ?? null,
    });

    const listed = conversations.value?.find(({ id }) => id === message.conversationId);
    const linked = linkedConversation.value?.id === message.conversationId ? linkedConversation.value : undefined;
    const conversation = listed ?? linked;
    if (!conversation || compareIds(message.id, conversation.lastMessage?.id ?? "0") <= 0) return;
    conversation.lastMessage = message;
    if (userId.value && message.senderId !== userId.value
      && compareIds(message.id, conversation.lastReadMessageId ?? "0") > 0) {
      conversation.unreadCount++;
    }
    if (linked && linked !== conversation) linkedConversation.value = conversation;
    if (conversations.value) {
      conversations.value = mergeConversations(conversations.value, [conversation]);
    }
  }

  function receiveRead({ conversationId, messageId, userId: readerId }: ReadReceipt) {
    const conversation = conversations.value?.find(({ id }) => id === conversationId)
      ?? (linkedConversation.value?.id === conversationId ? linkedConversation.value : undefined);
    if (!conversation) return;
    if (readerId === userId.value) {
      const previous = conversation.lastReadMessageId ?? "0";
      if (compareIds(messageId, previous) <= 0) return;
      conversation.lastReadMessageId = messageId;
      if (conversation.lastMessage && compareIds(messageId, conversation.lastMessage.id) >= 0) {
        conversation.unreadCount = 0;
      } else {
        const newlyRead = histories.get(conversationId)?.messages.filter(({ id, senderId }) =>
          senderId !== readerId && compareIds(id, previous) > 0 && compareIds(id, messageId) <= 0,
        ).length ?? 0;
        conversation.unreadCount = Math.max(0, conversation.unreadCount - newlyRead);
      }
    } else if (readerId === conversation.recipientId
      && compareIds(messageId, conversation.recipientLastReadMessageId ?? "0") > 0) {
      conversation.recipientLastReadMessageId = messageId;
    }
  }

  return { conversations, linkedConversation, userId, histories, listError, listCursor, listRevision, loadingMore, isFresh, invalidateList, refreshList, loadMore, storeHistory, receiveMessage, receiveRead };
});
