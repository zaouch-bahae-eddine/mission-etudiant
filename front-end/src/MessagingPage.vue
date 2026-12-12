<script setup lang="ts">
import { PhArrowLeft, PhArrowRight, PhArrowUpRight, PhArrowsClockwise, PhBriefcase, PhCaretUp, PhCheck, PhMagnifyingGlass, PhMapPin } from "@phosphor-icons/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import InputText from "primevue/inputtext";
import Message from "primevue/message";
import messagingMascot from "./assets/Mascotte-taupe-messagerie-mobile.png";
import MessageComposer from "./components/MessageComposer.vue";
import ConversationMissionHeader from "./components/ConversationMissionHeader.vue";
import MissionSchedule from "./components/MissionSchedule.vue";
import MissionPriceBadge from "./components/MissionPriceBadge.vue";
import PageHeader from "./components/PageHeader.vue";
import PublicStudentAvatar from "./components/PublicStudentAvatar.vue";
import { compareMessagingIds as compareIds, locationMapUrl, mergeConversations, useMessagingSocket, type ChatMessage, type Conversation, type SharedLocation } from "./messaging";
import { useMissionCover } from "./missionImages";
import { Routes } from "./router";
import { useMessagingCache } from "./stores/messagingCache";
import { useSessionStore } from "./stores/session";
import { storeToRefs } from "pinia";

const route = useRoute();
const { on, emit, connected, connectionError, connect, request } = useMessagingSocket();
const cache = useMessagingCache();
const sessionStore = useSessionStore();
const { conversations, linkedConversation, userId, listError, listCursor, listRevision, loadingMore } = storeToRefs(cache);
const nameSearch = ref("");
const search = computed(() => nameSearch.value.trim());
const unreadOnly = ref(false);
const filteredList = computed(() => !!search.value || unreadOnly.value);
const searchResults = ref<Conversation[]>([]);
const searchCursor = ref<string | null>(null);
const searchLoading = ref(false);
const searchError = ref(false);
let searchVersion = 0;
let searchPageCount = 1;
const matchingConversations = computed(() => {
  if (!filteredList.value) return conversations.value ?? [];
  const live = new Map(conversations.value?.map((row) => [row.id, row]));
  return mergeConversations(searchResults.value.map((row) => {
    const current = live.get(row.id);
    return current && compareIds(current.lastMessage?.id ?? "0", row.lastMessage?.id ?? "0") >= 0 ? current : row;
  }).filter((row) => !unreadOnly.value || row.unreadCount > 0));
});
const moreConversations = computed(() => filteredList.value ? searchCursor.value : listCursor.value);
const selection = computed(() => typeof route.query.conversation === "string" ? route.query.conversation : "");
const current = computed(() => conversations.value?.find(({ id }) => id === selection.value)
  ?? (linkedConversation.value?.id === selection.value ? linkedConversation.value : undefined));
const missionCover = useMissionCover(computed(() => current.value?.missionAvailable ? current.value.missionId : undefined));

watch([selection, connected, () => sessionStore.session], async ([id, online], _, onCleanup) => {
  linkedConversation.value = undefined;
  if (!online || !/^[1-9]\d{0,18}$/.test(id)) return;
  let active = true;
  onCleanup(() => { active = false; });
  try {
    const result = await request("conversation:list", { conversationId: id });
    if (active) {
      userId.value = result.userId;
      linkedConversation.value = result.conversations[0];
    }
  } catch {
    // The conversation can still be opened from the list when it loads.
  }
}, { immediate: true });

async function loadSearch(cursor?: string) {
  const version = ++searchVersion;
  searchLoading.value = true;
  searchError.value = false;
  try {
    const filters = { search: search.value || undefined, unreadOnly: unreadOnly.value || undefined };
    let rows = cursor ? searchResults.value : [];
    let result = await request("conversation:list", { ...filters, cursor });
    for (let page = 1; ; page++) {
      if (version !== searchVersion) return;
      rows = mergeConversations(rows, result.conversations);
      if (cursor || page >= searchPageCount || !result.nextCursor) break;
      result = await request("conversation:list", { ...filters, cursor: result.nextCursor });
    }
    searchResults.value = rows;
    searchCursor.value = result.nextCursor;
    if (cursor) searchPageCount++;
  } catch {
    if (version === searchVersion) searchError.value = true;
  } finally {
    if (version === searchVersion) searchLoading.value = false;
  }
}

watch([search, unreadOnly, connected, listRevision], ([query, unread, online], [previousQuery, previousUnread, previouslyOnline], onCleanup) => {
  searchVersion++;
  if (query !== previousQuery || unread !== previousUnread || online !== previouslyOnline) {
    searchResults.value = [];
    searchCursor.value = null;
    searchPageCount = 1;
  }
  searchLoading.value = false;
  searchError.value = false;
  if ((!query && !unread) || !online) return;
  searchLoading.value = true;
  const timer = setTimeout(() => void loadSearch(), query !== previousQuery ? 200 : 0);
  onCleanup(() => clearTimeout(timer));
}, { flush: "sync" });

function loadMoreConversations() {
  if (filteredList.value) {
    if (searchCursor.value) void loadSearch(searchCursor.value);
  } else {
    void cache.loadMore((cursor) => request("conversation:list", { cursor }));
  }
}
const viewingProfile = computed(() => route.query.profil === "1" && !!current.value?.recipientId);
const recipientProfileLink = computed(() => {
  const conversation = current.value;
  if (!conversation?.recipientId) return;
  return conversation.recipientHasPublicProfile
    ? { name: Routes.PUBLIC_STUDENT.name, params: { id: conversation.recipientId }, query: { conversation: conversation.id } }
    : { name: Routes.MESSAGES.name, query: { conversation: conversation.id, profil: "1" } };
});
const missionLink = computed(() => {
  const conversation = current.value;
  if (!conversation?.missionAvailable) return;
  return {
    name: Routes.MISSION_DETAILS.name,
    params: { id: conversation.missionId },
    query: { conversation: conversation.id },
  };
});
const emptyHistory: ChatMessage[] = [];
const history = computed(() => cache.histories.get(selection.value)?.messages ?? emptyHistory);
const expandedDates = ref(new Set<string>());
const draft = ref("");
const photo = ref<Blob | null>(null);
const sharedLocation = ref<SharedLocation | null>(null);
const photoPreview = ref<string | null>(null);
const loading = ref(false);
const sending = ref(false);
const historyCursor = computed(() => cache.histories.get(selection.value)?.nextCursor);
const historyError = ref("");
const failedHistoryCursor = ref<string>();
const sendError = ref("");
const transcript = ref<HTMLElement>();
const pendingReads = new Map<string, symbol>();
const recipientWriting = ref(false);
const writingIdleMs = 1800;
const writingExpiryMs = 5000;
let writingConversationId: string | undefined;
let lastWritingSignal = 0;
let writingIdleTimer: ReturnType<typeof setTimeout> | undefined;
let writingExpiryTimer: ReturnType<typeof setTimeout> | undefined;
const pageSize = 50;
const olderMessagesThreshold = 160;
let historyVersion = 0;
const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const conversationTime = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

function messagePreview(message?: ChatMessage | null) {
  const content = message?.content;
  if (!content || typeof content === "string") return content ?? "";
  return content.text || ("type" in content
    ? content.type === "photo" ? "Photo" : "Position partagée"
    : "Mission partagée");
}

function toggleDate(id: string) {
  if (!expandedDates.value.delete(id)) expandedDates.value.add(id);
}

function updatePhotoPreview(visible: boolean) {
  if (!visible) photoPreview.value = null;
}

function clickMessage(event: MouseEvent, id: string) {
  if (event.target instanceof Element && event.target.closest("details, a, button")) return;
  if (window.getSelection()?.toString()) return;
  toggleDate(id);
}

const recipientReadId = computed(() => current.value?.recipientLastReadMessageId ?? "0");
const lastSeenMessageId = computed(() => {
  const messages = history.value;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.senderId === userId.value && compareIds(message.id, recipientReadId.value) <= 0) return message.id;
  }
});

async function markVisibleMessagesRead() {
  const conversation = current.value;
  const panel = transcript.value;
  if (!conversation || !panel || !connected.value || viewingProfile.value || document.hidden
    || !document.hasFocus() || pendingReads.has(conversation.id)) return;
  const bounds = panel.getBoundingClientRect();
  const top = Math.max(bounds.top, 0);
  const bottom = Math.min(bounds.bottom, window.innerHeight);
  const previous = conversation.lastReadMessageId ?? "0";
  let latest = previous;
  for (const element of panel.querySelectorAll<HTMLElement>("[data-incoming-id]")) {
    const id = element.dataset.incomingId;
    if (!id || compareIds(id, latest) <= 0) continue;
    const rect = element.getBoundingClientRect();
    const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
    if (visible >= Math.min(rect.height, bottom - top) / 2 && visible > 0) latest = id;
  }
  if (latest === previous) return;
  const pending = Symbol();
  const session = sessionStore.session;
  pendingReads.set(conversation.id, pending);
  let saved = false;
  try {
    await request("message:read", { conversationId: conversation.id, messageId: latest });
    if (sessionStore.session !== session) return;
    cache.receiveRead({ conversationId: conversation.id, messageId: latest, userId: userId.value });
    saved = true;
  } catch {
    // The next scroll, focus or update can retry an unconfirmed read.
  } finally {
    if (pendingReads.get(conversation.id) === pending) pendingReads.delete(conversation.id);
    if (saved && current.value?.id === conversation.id) void markVisibleMessagesRead();
  }
}

watch([history, selection], ([messages, id], [previous, previousId]) => {
  const panel = transcript.value;
  const height = panel?.scrollHeight ?? 0;
  const nearBottom = !panel || height - panel.scrollTop - panel.clientHeight < 80;
  const earlier = id === previousId && messages[0] && previous[0]
    && compareIds(messages[0].id, previous[0].id) < 0;
  const anchor = earlier && previous[0]
    ? panel?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(previous[0].id)}"]`)
    : undefined;
  const anchorTop = anchor?.getBoundingClientRect().top;
  void nextTick(() => {
    const currentPanel = transcript.value;
    if (!currentPanel || id !== selection.value) return;
    if (earlier && currentPanel === panel && anchor && anchorTop !== undefined) {
      currentPanel.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    }
    else if (!previous.length || id !== previousId || nearBottom) currentPanel.scrollTop = currentPanel.scrollHeight;
    void markVisibleMessagesRead();
  });
});
watch(transcript, (panel) => {
  if (!panel) return;
  panel.scrollTop = panel.scrollHeight;
  void markVisibleMessagesRead();
}, { flush: "post" });

function loadList() {
  return cache.refreshList((cursor) => request("conversation:list", { cursor }));
}

async function loadHistory(cursor?: string) {
  const conversationId = current.value?.id;
  if (!connected.value || !conversationId || (cursor && loading.value)) return;
  const version = ++historyVersion;
  loading.value = true;
  historyError.value = "";
  failedHistoryCursor.value = undefined;
  try {
    const { messages, nextCursor } = await request("message:history", { conversationId, cursor, limit: pageSize });
    if (version !== historyVersion || selection.value !== conversationId) return;
    cache.storeHistory(conversationId, messages, nextCursor, cursor);
  } catch {
    if (version === historyVersion) {
      failedHistoryCursor.value = cursor;
      historyError.value = cursor
        ? "Impossible de charger les messages précédents."
        : "Impossible de charger les messages.";
    }
  } finally {
    if (version === historyVersion) loading.value = false;
  }
}

function loadOlderMessages() {
  if (historyCursor.value) void loadHistory(historyCursor.value);
}

function onTranscriptScroll() {
  void markVisibleMessagesRead();
  const panel = transcript.value;
  if (!panel || viewingProfile.value || historyError.value
    || panel.scrollHeight <= panel.clientHeight || panel.scrollTop > olderMessagesThreshold) return;
  loadOlderMessages();
}

async function send() {
  const conversationId = current.value?.id;
  const content = draft.value.trim();
  const attachment = photo.value;
  const location = sharedLocation.value;
  const session = sessionStore.session;
  if (!conversationId || (!content && !attachment && !location) || sending.value || !connected.value) return;
  stopWriting();
  sending.value = true;
  sendError.value = "";
  try {
    const bytes = await attachment?.arrayBuffer();
    if (sessionStore.session !== session) return;
    const { message } = await request("message:send", {
      conversationId, content: content || undefined, photo: bytes, location: location ?? undefined,
    });
    if (sessionStore.session !== session) return;
    cache.receiveMessage(message);
    if (selection.value === conversationId && draft.value.trim() === content) draft.value = "";
    if (selection.value === conversationId && photo.value === attachment) photo.value = null;
    if (selection.value === conversationId && sharedLocation.value === location) sharedLocation.value = null;
  } catch (error) {
    if (selection.value !== conversationId || sessionStore.session !== session) return;
    const code = error instanceof Error ? error.message : "";
    if (code === "INVALID_PHOTO") sendError.value = "Cette photo doit être au format JPEG, PNG ou WebP.";
    else if (code === "PHOTO_UPLOAD_FAILED") sendError.value = "Impossible d’envoyer la photo. Réessaie.";
    else sendError.value = "L’envoi n’a pas pu être confirmé. Vérifie la conversation avant de réessayer.";
  } finally {
    if (sessionStore.session === session) sending.value = false;
  }
}

function stopWriting() {
  clearTimeout(writingIdleTimer);
  if (writingConversationId && connected.value) {
    emit("writing", { conversationId: writingConversationId, writing: false });
  }
  writingConversationId = undefined;
  lastWritingSignal = 0;
}

function clearRecipientWriting() {
  clearTimeout(writingExpiryTimer);
  recipientWriting.value = false;
}

watch(draft, (value) => {
  const conversationId = current.value?.id;
  if (!value.trim() || !conversationId || !connected.value) {
    stopWriting();
    return;
  }
  const now = Date.now();
  if (writingConversationId !== conversationId || now - lastWritingSignal >= writingIdleMs) {
    emit("writing", { conversationId, writing: true });
    writingConversationId = conversationId;
    lastWritingSignal = now;
  }
  clearTimeout(writingIdleTimer);
  writingIdleTimer = setTimeout(stopWriting, writingIdleMs);
}, { flush: "sync" });

watch([selection, () => sessionStore.session], () => {
  stopWriting();
  clearRecipientWriting();
  historyVersion++;
  expandedDates.value.clear();
  draft.value = "";
  photo.value = null;
  sharedLocation.value = null;
  photoPreview.value = null;
  loading.value = false;
  sendError.value = "";
  historyError.value = "";
  failedHistoryCursor.value = undefined;
}, { flush: "sync" });
watch([() => current.value?.id, connected], ([id, online]) => {
  if (id && online) void loadHistory();
});
watch(() => sessionStore.session, (session) => {
  pendingReads.clear();
  sending.value = false;
  if (session) connect();
}, { flush: "sync" });
watch(connected, (online) => {
  if (online) {
    if (!cache.isFresh()) void loadList();
  } else {
    stopWriting();
    clearRecipientWriting();
  }
});
watch(viewingProfile, (visible) => {
  if (!visible) void markVisibleMessagesRead();
}, { flush: "post" });
on("message:new", (message: ChatMessage) => {
  if (message.conversationId === selection.value && message.senderId === current.value?.recipientId) clearRecipientWriting();
});
on("writing", (event: { conversationId: string; userId: string; writing: boolean }) => {
  if (event.conversationId !== current.value?.id || event.userId !== current.value.recipientId) return;
  clearRecipientWriting();
  if (event.writing) {
    recipientWriting.value = true;
    writingExpiryTimer = setTimeout(clearRecipientWriting, writingExpiryMs);
  }
});
onMounted(() => {
  connect();
  window.addEventListener("scroll", markVisibleMessagesRead, { passive: true });
  window.addEventListener("focus", markVisibleMessagesRead);
  document.addEventListener("visibilitychange", markVisibleMessagesRead);
});
onBeforeUnmount(() => {
  historyVersion++;
  stopWriting();
  clearRecipientWriting();
  window.removeEventListener("scroll", markVisibleMessagesRead);
  window.removeEventListener("focus", markVisibleMessagesRead);
  document.removeEventListener("visibilitychange", markVisibleMessagesRead);
});
</script>

<template>
  <main class="mx-auto flex h-full min-h-0 w-full max-w-6xl flex-col gap-3 px-4 py-3 text-slate-950 sm:gap-4 sm:px-8 sm:py-6">
    <div class="shrink-0" :class="{ 'hidden md:block': selection }">
      <PageHeader
        title="Messagerie" description="Retrouve tes échanges et discute autour de tes missions."
        :illustration="{ src: messagingMascot, width: 1535, height: 1024 }"
        class="max-h-[30dvh]"
      />
    </div>
    <RouterLink
      v-if="selection && !viewingProfile" :to="{ query: {} }"
      class="inline-flex w-fit shrink-0 items-center gap-2 rounded-md px-2 py-1 text-sm font-semibold text-violet-800 hover:bg-violet-100 focus-visible:outline-2 md:hidden"
    >
      <PhArrowLeft class="size-4 shrink-0" aria-hidden="true" /> Conversations
    </RouterLink>
    <div v-if="connectionError || listError" class="grid justify-items-start gap-2">
      <Message severity="error">{{ connectionError || listError }}</Message>
      <Button label="Réessayer" size="small" outlined @click="connected ? loadList() : connect()">
        <template #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
      </Button>
    </div>
    <p v-else-if="!connected && !conversations" role="status" class="text-sm text-slate-600">Connexion à la messagerie…</p>
    <p v-else-if="!conversations" role="status" class="text-sm text-slate-600">Chargement des conversations…</p>
    <div v-if="conversations || current" v-show="!viewingProfile" class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
      <nav
        aria-labelledby="conversation-list-title"
        class="min-h-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-2xl border border-violet-100 bg-white shadow-sm md:grid"
        :class="selection ? 'hidden' : 'grid'"
      >
        <header class="grid min-w-0 gap-3 border-b border-violet-100 bg-violet-50/50 px-4 py-4">
          <h2 id="conversation-list-title" class="text-xl font-semibold tracking-tight text-violet-950">Messages</h2>
          <div class="relative min-w-0">
            <PhMagnifyingGlass class="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-violet-500" aria-hidden="true" />
            <InputText
              v-model="nameSearch" type="search" maxlength="120" aria-label="Rechercher une conversation par nom"
              placeholder="Rechercher par nom" class="min-w-0 w-full rounded-full! border-violet-200! bg-white! py-2! pl-9! text-sm!"
            />
          </div>
          <div class="flex gap-1.5" role="group" aria-label="Filtrer les conversations">
            <button
              v-for="filter in [{ label: 'Toutes', unread: false }, { label: 'Non lues', unread: true }]" :key="filter.label"
              type="button" :aria-pressed="unreadOnly === filter.unread"
              class="rounded-full px-3 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
              :class="unreadOnly === filter.unread ? 'bg-violet-200/80 text-violet-950' : 'text-violet-700 hover:bg-violet-100'"
              @click="unreadOnly = filter.unread"
            >{{ filter.label }}</button>
          </div>
        </header>
        <div class="grid content-start gap-0.5 overflow-y-auto overscroll-contain p-2 [scrollbar-color:#ddd6fe_transparent] [scrollbar-width:thin]">
          <RouterLink
            v-for="conversation in matchingConversations" :key="conversation.id"
            :to="{ query: { conversation: conversation.id } }"
            :aria-current="conversation.id === selection ? 'true' : undefined"
            class="grid h-[76px] min-w-0 grid-cols-[44px_minmax(0,1fr)] items-center gap-3 rounded-xl px-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet-500"
            :class="conversation.id === selection ? 'bg-violet-100 hover:bg-violet-100/80' : 'hover:bg-violet-50'"
          >
            <PublicStudentAvatar
              :name="conversation.recipientName" :url="conversation.recipientAvatarUrl" class="size-11 text-sm"
            />
            <span class="grid min-w-0 gap-0.5">
              <span class="flex min-w-0 items-baseline justify-between gap-2">
                <span class="truncate text-sm font-semibold text-slate-950">{{ conversation.recipientName || "Utilisateur" }}</span>
                <time
                  v-if="conversation.lastMessage" :datetime="conversation.lastMessage.createdAt"
                  :title="date.format(new Date(conversation.lastMessage.createdAt))"
                  class="shrink-0 text-[11px] tabular-nums text-slate-500"
                >{{ conversationTime.format(new Date(conversation.lastMessage.createdAt)) }}</time>
              </span>
              <span class="truncate text-xs font-medium leading-4 text-violet-700">{{ conversation.missionTitle }}</span>
              <span class="flex min-h-5 min-w-0 items-center justify-between gap-2">
                <span class="min-w-0 truncate text-xs leading-5 text-slate-600">{{ messagePreview(conversation.lastMessage) }}</span>
                <template v-if="conversation.unreadCount > 0">
                  <span class="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-violet-700 px-1 text-[10px] font-semibold tabular-nums text-white" aria-hidden="true">
                    {{ conversation.unreadCount > 99 ? "99+" : conversation.unreadCount }}
                  </span>
                  <span class="sr-only">{{ conversation.unreadCount }} {{ conversation.unreadCount === 1 ? 'message non lu' : 'messages non lus' }}</span>
                </template>
              </span>
            </span>
          </RouterLink>
          <div v-if="searchError" class="grid justify-items-start gap-2 p-2">
            <Message severity="error">Impossible de charger les conversations filtrées.</Message>
            <Button label="Réessayer" size="small" outlined @click="loadSearch(searchCursor ?? undefined)" />
          </div>
          <p v-else-if="searchLoading && !matchingConversations.length" role="status" class="p-3 text-sm text-slate-600">Chargement…</p>
          <p v-else-if="!matchingConversations.length && !moreConversations" role="status" class="p-3 text-sm text-slate-600">
            {{ search ? "Aucune conversation ne correspond à cette recherche." : unreadOnly ? "Aucune conversation non lue." : "Tu n’as encore aucune conversation." }}
          </p>
          <Button
            v-if="moreConversations && !searchError" label="Charger plus de conversations" size="small" text
            :disabled="!connected" :loading="filteredList ? searchLoading : loadingMore" @click="loadMoreConversations"
          />
        </div>
      </nav>
      <section v-if="current" class="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl border border-violet-100 bg-white">
        <header class="grid items-center gap-1.5 border-b border-violet-100 px-2.5 py-1.5 xl:grid-cols-2">
          <div class="min-w-0 wrap-anywhere">
            <RouterLink
              v-if="recipientProfileLink" :to="recipientProfileLink"
              class="flex w-fit items-center gap-2 rounded-lg px-1 py-0.5 text-violet-900 hover:bg-violet-50 focus-visible:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <PublicStudentAvatar :name="current.recipientName" :url="current.recipientAvatarUrl" class="size-8 text-xs" />
              <h2 class="min-w-0 wrap-anywhere text-base font-semibold">{{ current.recipientName || "Utilisateur" }}</h2>
            </RouterLink>
            <h2 v-else class="text-base font-semibold">{{ current.recipientName || "Utilisateur" }}</h2>
          </div>
          <ConversationMissionHeader
            :title="current.missionTitle" :category-id="current.missionCategoryId"
            :image-url="missionCover" :to="missionLink" variant="compact"
          />
        </header>
        <div ref="transcript" class="grid min-h-0 content-start gap-2 overflow-y-auto overscroll-contain bg-violet-50/45 px-3 py-2.5 [scrollbar-color:#ddd6fe_transparent] [scrollbar-width:thin] sm:px-4" @scroll.passive="onTranscriptScroll">
          <Button
            v-if="historyCursor && !historyError"
            :label="loading ? 'Chargement des messages précédents…' : 'Messages précédents'" size="small" text
            class="justify-self-center rounded-full! bg-white/80! px-3! text-violet-700! hover:bg-violet-100!" :disabled="loading || !connected"
            @click="loadOlderMessages"
          >
            <template #icon><PhCaretUp class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
          <div v-if="historyError" class="grid justify-items-start gap-2">
            <Message severity="error">{{ historyError }}</Message>
            <Button label="Réessayer" size="small" text :disabled="!connected" @click="loadHistory(failedHistoryCursor)">
              <template #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
          <p v-if="loading && !history.length" role="status" class="text-sm text-slate-600">Chargement des messages…</p>
          <ol class="grid gap-2" aria-live="polite">
            <li
              v-for="(message, index) in history" :key="message.id"
              :data-message-id="message.id"
              :data-incoming-id="message.senderId === current.recipientId ? message.id : undefined"
              class="grid min-w-0 grid-cols-[1.5rem_minmax(0,1fr)] items-end gap-x-1.5 gap-y-0.5 text-sm"
              :class="[
                message.senderId === userId ? 'justify-self-end' : 'justify-self-start',
                typeof message.content === 'string' ? 'max-w-[calc(75%+1.875rem)]' : 'max-w-[95%]',
              ]"
            >
              <PublicStudentAvatar
                v-if="message.senderId === current.recipientId && history[index + 1]?.senderId !== message.senderId"
                :name="current.recipientName"
                :url="current.recipientAvatarUrl"
                class="col-start-1 row-start-1 size-6 text-[0.6rem]"
              />
              <div
                class="relative col-start-2 row-start-1 grid min-w-0 max-w-full cursor-pointer gap-1.5"
                :class="[
                  message.senderId === userId ? 'outgoing justify-self-end' : 'justify-self-start',
                  typeof message.content !== 'string' && 'type' in message.content && message.content.type === 'photo'
                    ? ['rounded-2xl px-3 py-2', message.senderId === userId ? 'bg-violet-100/90' : 'bg-white/90']
                    : 'grid-cols-1',
                ]"
                @click="clickMessage($event, message.id)"
              >
                <button
                  type="button" class="pointer-events-none absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
                  :aria-label="expandedDates.has(message.id) ? 'Masquer la date et l’heure du message' : 'Afficher la date et l’heure du message'"
                  :aria-expanded="expandedDates.has(message.id)" @click.stop="toggleDate(message.id)"
                />
                <p v-if="typeof message.content === 'string'" class="chat-text">{{ message.content }}</p>
                <template v-else-if="'type' in message.content && message.content.type === 'photo'">
                  <button
                    v-if="message.content.url" type="button" aria-label="Agrandir la photo"
                    class="grid cursor-zoom-in justify-items-start rounded-xl focus-visible:outline-2 focus-visible:outline-violet-500"
                    @click="photoPreview = message.content.url"
                  >
                    <img :src="message.content.url" alt="" class="max-h-64 max-w-full rounded-xl object-contain" @load="markVisibleMessagesRead" />
                  </button>
                  <p v-else class="text-sm text-slate-600">Photo indisponible.</p>
                  <p v-if="message.content.text" class="whitespace-pre-wrap wrap-anywhere">{{ message.content.text }}</p>
                </template>
                <template v-else-if="'type' in message.content && message.content.type === 'location'">
                  <a
                    :href="locationMapUrl(message.content)" rel="noreferrer"
                    class="shared-card location-card flex min-w-0 items-center gap-3 p-3 focus-visible:outline-2 focus-visible:outline-violet-700"
                  >
                    <span class="grid size-11 shrink-0 place-items-center rounded-[10px] bg-[#EDE9FE]">
                      <PhMapPin weight="duotone" :size="24" class="text-violet-700" aria-hidden="true" />
                    </span>
                    <span class="grid min-w-0 gap-0.5 wrap-anywhere">
                      <strong class="font-semibold">Position partagée</strong>
                      <span class="text-xs text-[#77738A]">Ouvrir dans Google Maps</span>
                    </span>
                    <PhArrowUpRight class="ml-auto size-4 shrink-0 text-violet-700" aria-hidden="true" />
                  </a>
                  <p v-if="message.content.text" class="chat-text">{{ message.content.text }}</p>
                </template>
                <template v-else>
                  <article class="shared-card w-[340px] max-w-full overflow-hidden">
                    <p class="flex items-center gap-2 bg-[#EDE9FE] px-3 py-2.5 font-semibold text-violet-700">
                      <PhBriefcase class="size-4 shrink-0" aria-hidden="true" /> Mission partagée
                    </p>
                    <div class="grid grid-cols-1 gap-2.5 p-3">
                      <ConversationMissionHeader
                        :title="current.missionTitle" :category-id="current.missionCategoryId"
                        :image-url="missionLink ? missionCover : undefined" :to="missionLink" variant="embedded"
                      />
                      <template v-if="missionLink">
                        <MissionSchedule class="flex-col items-start! pb-0! text-xs! text-[#77738A]!" :location="current.missionLocation" :datetime="current.missionDatetime" />
                        <MissionPriceBadge class="bg-transparent! p-0! font-bold! text-[#1E193B]! ring-0!" :price="current.missionPrice" fixed-decimals />
                      </template>
                      <p v-else class="text-[#77738A]">Cette mission a été retirée.</p>
                    </div>
                    <RouterLink
                      v-if="missionLink" :to="missionLink"
                      class="flex items-center justify-between gap-2 border-t border-[#EAE7EF] bg-[#FAF9FF] px-3 py-2.5 font-semibold text-violet-700 hover:bg-[#EDE9FE] focus-visible:outline-2 focus-visible:-outline-offset-2"
                    >
                      Voir la mission <PhArrowRight class="size-4 shrink-0" aria-hidden="true" />
                    </RouterLink>
                  </article>
                  <p v-if="message.content.text" class="chat-text">{{ message.content.text }}</p>
                </template>
              </div>
              <div class="col-start-2 flex min-w-0 flex-wrap items-center gap-x-1.5 px-1 text-[10px] leading-4 text-slate-600 empty:hidden"
                :class="message.senderId === userId ? 'justify-end' : 'justify-start'"
              >
                <Transition
                  enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
                  enter-from-class="translate-y-0.5 scale-90 opacity-0 motion-reduce:translate-none motion-reduce:scale-none"
                  leave-active-class="transition-opacity duration-150 ease-out motion-reduce:transition-none"
                  leave-to-class="opacity-0"
                >
                  <time
                    v-if="expandedDates.has(message.id)" :datetime="message.createdAt"
                    class="tabular-nums" :class="message.senderId === userId ? 'origin-right' : 'origin-left'"
                  >
                    {{ date.format(new Date(message.createdAt)) }}
                  </time>
                </Transition>
                <button
                  v-if="expandedDates.has(message.id) && typeof message.content !== 'string' && 'type' in message.content && message.content.type === 'photo' && message.content.url"
                  type="button" class="text-violet-800 underline" @click="photoPreview = message.content.url"
                >Agrandir la photo</button>
                <span v-if="message.senderId === userId && compareIds(message.id, recipientReadId) > 0" title="Envoyé" class="inline-flex text-violet-500">
                  <PhCheck class="size-3" aria-hidden="true" />
                  <span class="sr-only">Envoyé</span>
                </span>
              </div>
              <Transition
                enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
                enter-from-class="translate-y-0.5 scale-90 opacity-0 motion-reduce:transform-none"
                leave-active-class="transition-opacity duration-150 ease-out motion-reduce:transition-none"
                leave-to-class="opacity-0"
              >
                <span v-if="message.id === lastSeenMessageId" class="col-start-2 justify-self-end pr-1" :title="`Lu par ${current.recipientName || 'ton interlocuteur'}`">
                  <PublicStudentAvatar :name="current.recipientName" :url="current.recipientAvatarUrl" class="size-[17px] text-[0.5rem]" />
                  <span class="sr-only">Lu par {{ current.recipientName || "ton interlocuteur" }}</span>
                </span>
              </Transition>
            </li>
          </ol>
        </div>
        <MessageComposer
          :key="current.id" v-model:draft="draft" v-model:photo="photo" v-model:location="sharedLocation"
          :connected="connected" :sending="sending" @send="send" @blur="stopWriting"
        >
          <p role="status" class="text-xs text-slate-600" :class="{ 'sr-only': !recipientWriting }">
            {{ recipientWriting ? `${current.recipientName || "Ton interlocuteur"} est en train d’écrire…` : "" }}
          </p>
          <Message v-if="sendError" severity="error">{{ sendError }}</Message>
        </MessageComposer>
      </section>
      <p v-else-if="selection" class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">Cette conversation est indisponible.</p>
      <p v-else class="hidden place-items-center rounded-2xl border border-slate-200 bg-white p-5 text-center text-slate-600 md:grid">
        Choisis une conversation pour afficher ses messages.
      </p>
    </div>
    <section v-if="viewingProfile && current" class="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5">
      <RouterLink :to="{ name: Routes.MESSAGES.name, query: { conversation: current.id } }" class="inline-flex w-fit items-center gap-2 text-sm font-semibold text-violet-800 hover:underline">
        <PhArrowLeft class="size-4 shrink-0" aria-hidden="true" /> Retour à la conversation
      </RouterLink>
      <div class="flex items-center gap-4">
        <PublicStudentAvatar :name="current.recipientName" :url="current.recipientAvatarUrl" class="size-16 text-xl" />
        <h2 class="min-w-0 wrap-anywhere text-xl font-bold">{{ current.recipientName || "Utilisateur" }}</h2>
      </div>
    </section>
    <Dialog
      :visible="photoPreview !== null" header="Photo" modal dismissable-mask
      class="w-[min(94vw,64rem)]" @update:visible="updatePhotoPreview"
    >
      <img v-if="photoPreview" :src="photoPreview" alt="Photo de la conversation" class="mx-auto max-h-[75dvh] max-w-full rounded-lg object-contain" />
    </Dialog>
  </main>
</template>

<style scoped>
.chat-text {
  justify-self: start;
  max-width: 100%;
  padding: 10px 14px;
  border: 1px solid #e5e1ec;
  border-radius: 18px 18px 18px 5px;
  background: #fff;
  color: #1e193b;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.outgoing .chat-text {
  justify-self: end;
  border: 0;
  border-radius: 18px 18px 5px 18px;
  background: var(--color-violet-700);
  color: #fff;
}

.shared-card {
  justify-self: start;
  max-width: 100%;
  border: 1px solid #ddd6fe;
  border-radius: 14px;
  background: #fff;
  color: #1e193b;
}

.outgoing .shared-card {
  justify-self: end;
}

.location-card {
  transition: background-color var(--app-hover-duration) ease-out;
}

.location-card:hover {
  background-color: #faf9ff;
}
</style>
