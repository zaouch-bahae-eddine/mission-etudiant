import { defineStore } from "pinia";
import { reactive, ref, watch } from "vue";
import type { ChatMessage, Conversation, ConversationList, ReadReceipt } from "../messaging";
import { useSessionStore } from "./session";

const conversationsTtl = 45_000;

type CachedHistory = {
  messages: ChatMessage[];
  newestFetchedId: string | null;
  hasOlder: boolean;
};

function compareIds(a: string, b: string) {
  return a.length - b.length || a.localeCompare(b);
}

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(existing.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => compareIds(a.id, b.id));
}

export const useMessagingCache = defineStore("messagingCache", () => {
  const sessionStore = useSessionStore();
  const conversations = ref<Conversation[]>();
  const userId = ref("");
  const histories = reactive(new Map<string, CachedHistory>());
  const listError = ref("");
  let fetchedAt = 0;
  let revision = 0;
  let pendingList: Promise<void> | undefined;

  watch(() => sessionStore.session, () => {
    conversations.value = undefined;
    userId.value = "";
    histories.clear();
    listError.value = "";
    fetchedAt = 0;
    revision++;
    pendingList = undefined;
  }, { flush: "sync" });

  function isFresh() {
    return fetchedAt !== 0 && Date.now() - fetchedAt < conversationsTtl;
  }

  function invalidateList() {
    fetchedAt = 0;
    revision++;
  }

  function refreshList(load: () => Promise<ConversationList>) {
    const session = sessionStore.session;
    if (!session) return Promise.resolve();
    if (pendingList) return pendingList;
    listError.value = "";
    const refresh = async () => {
      try {
        while (sessionStore.session === session) {
          const currentRevision = revision;
          const result = await load();
          if (sessionStore.session !== session) return;
          if (currentRevision !== revision) continue;

          userId.value = result.userId;
          conversations.value = result.conversations;
          const visibleIds = new Set(result.conversations.map(({ id }) => id));
          for (const id of histories.keys()) {
            if (!visibleIds.has(id)) histories.delete(id);
          }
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

  function storeHistory(conversationId: string, messages: ChatMessage[], limit: number, beforeId?: string) {
    const previous = histories.get(conversationId);
    const sorted = mergeMessages([], messages.filter((message) => message.conversationId === conversationId));
    if (beforeId) {
      histories.set(conversationId, {
        messages: mergeMessages(previous?.messages ?? [], sorted),
        newestFetchedId: previous?.newestFetchedId ?? null,
        hasOlder: messages.length === limit,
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
      hasOlder: keptOlder ? (previous?.hasOlder ?? false) : messages.length === limit,
    });
  }

  function receiveMessage(message: ChatMessage) {
    if (!sessionStore.session) return;
    const previous = histories.get(message.conversationId);
    histories.set(message.conversationId, {
      messages: mergeMessages(previous?.messages ?? [], [message]),
      newestFetchedId: previous?.newestFetchedId ?? null,
      hasOlder: previous?.hasOlder ?? false,
    });

    const index = conversations.value?.findIndex(({ id }) => id === message.conversationId) ?? -1;
    const conversation = conversations.value?.[index];
    if (!conversation || compareIds(message.id, conversation.lastMessage?.id ?? "0") <= 0) return;
    conversation.lastMessage = message;
    if (userId.value && message.senderId !== userId.value
      && compareIds(message.id, conversation.lastReadMessageId ?? "0") > 0) {
      conversation.unreadCount++;
    }
    conversations.value?.splice(index, 1);
    conversations.value?.unshift(conversation);
  }

  function receiveRead({ conversationId, messageId, userId: readerId }: ReadReceipt) {
    const conversation = conversations.value?.find(({ id }) => id === conversationId);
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

  return { conversations, userId, histories, listError, isFresh, invalidateList, refreshList, storeHistory, receiveMessage, receiveRead };
});
