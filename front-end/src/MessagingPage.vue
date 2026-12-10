<script setup lang="ts">
import { PhArrowLeft, PhArrowRight, PhArrowsClockwise, PhBriefcase, PhCaretUp, PhMagnifyingGlass, PhMapPin } from "@phosphor-icons/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import Badge from "primevue/badge";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import InputText from "primevue/inputtext";
import Message from "primevue/message";
import messagingMascot from "./assets/Mascotte-taupe-messagerie-mobile.png";
import MessageComposer from "./components/MessageComposer.vue";
import MissionSchedule from "./components/MissionSchedule.vue";
import MissionCategoryLabel from "./components/MissionCategoryLabel.vue";
import PageHeader from "./components/PageHeader.vue";
import PublicStudentAvatar from "./components/PublicStudentAvatar.vue";
import { locationMapUrl, useMessagingSocket, type ChatMessage, type SharedLocation } from "./messaging";
import { Routes } from "./router";
import { useMessagingCache } from "./stores/messagingCache";
import { useSessionStore } from "./stores/session";
import { storeToRefs } from "pinia";

const route = useRoute();
const { socket, connected, connectionError, connect, request } = useMessagingSocket();
const cache = useMessagingCache();
const sessionStore = useSessionStore();
const { conversations, userId, listError } = storeToRefs(cache);
const nameSearch = ref("");
function searchableName(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}
const matchingConversations = computed(() => {
  const query = searchableName(nameSearch.value.trim());
  return conversations.value?.filter(({ recipientName }) => searchableName(recipientName || "Utilisateur").includes(query)) ?? [];
});
const selection = computed(() => typeof route.query.conversation === "string" ? route.query.conversation : "");
const current = computed(() => conversations.value?.find(({ id }) => id === selection.value));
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
const hasOlder = computed(() => cache.histories.get(selection.value)?.hasOlder ?? false);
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
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

function compareIds(a: string, b: string) {
  return a.length - b.length || a.localeCompare(b);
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

const lastSeenMessageId = computed(() => {
  const newestMessage = history.value[history.value.length - 1];
  if (newestMessage?.senderId === userId.value) return current.value?.recipientLastReadMessageId;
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
  return cache.refreshList(() => request("conversation:list", {}));
}

async function loadHistory(beforeId?: string) {
  const conversationId = current.value?.id;
  if (!connected.value || !conversationId || (beforeId && loading.value)) return;
  const version = ++historyVersion;
  loading.value = true;
  historyError.value = "";
  failedHistoryCursor.value = undefined;
  try {
    const { messages } = await request("message:history", { conversationId, beforeId, limit: pageSize });
    if (version !== historyVersion || selection.value !== conversationId) return;
    cache.storeHistory(conversationId, messages, pageSize, beforeId);
  } catch {
    if (version === historyVersion) {
      failedHistoryCursor.value = beforeId;
      historyError.value = beforeId
        ? "Impossible de charger les messages précédents."
        : "Impossible de charger les messages.";
    }
  } finally {
    if (version === historyVersion) loading.value = false;
  }
}

function loadOlderMessages() {
  const oldest = history.value[0];
  if (hasOlder.value && oldest) void loadHistory(oldest.id);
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
    socket.emit("writing", { conversationId: writingConversationId, writing: false });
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
    socket.emit("writing", { conversationId, writing: true });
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
socket.on("message:new", (message: ChatMessage) => {
  if (message.conversationId === selection.value && message.senderId === current.value?.recipientId) clearRecipientWriting();
});
socket.on("writing", (event: { conversationId: string; userId: string; writing: boolean }) => {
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
    <p v-if="conversations?.length === 0" class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">
      Tu n’as encore aucune conversation.
    </p>
    <div v-else-if="conversations?.length" v-show="!viewingProfile" class="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]">
      <nav
        aria-label="Conversations"
        class="min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-2 rounded-2xl border border-slate-200 bg-white p-2 md:grid"
        :class="selection ? 'hidden' : 'grid'"
      >
        <div class="relative min-w-0">
          <PhMagnifyingGlass class="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <InputText
            v-model="nameSearch" type="search" aria-label="Rechercher une conversation par nom"
            placeholder="Rechercher par nom" class="min-w-0 w-full pl-9!"
          />
        </div>
        <div class="grid content-start gap-1 overflow-y-auto overscroll-contain">
          <RouterLink
            v-for="conversation in matchingConversations" :key="conversation.id"
            :to="{ query: { conversation: conversation.id } }"
            :aria-current="conversation.id === selection ? 'true' : undefined"
            class="flex min-w-0 items-center gap-3 rounded-xl p-3 hover:bg-violet-50"
            :class="{ 'bg-violet-100': conversation.id === selection }"
          >
            <PublicStudentAvatar
              :name="conversation.recipientName" :url="conversation.recipientAvatarUrl" class="size-10 text-sm"
            />
            <span class="grid min-w-0 gap-1 wrap-anywhere">
              <span class="font-semibold">{{ conversation.recipientName || "Utilisateur" }}</span>
              <span class="text-sm text-slate-600">{{ conversation.missionTitle }}</span>
              <MissionCategoryLabel :category-id="conversation.missionCategoryId" />
              <span v-if="conversation.lastMessage" class="truncate text-sm text-slate-600">
                {{ typeof conversation.lastMessage.content === "string" ? conversation.lastMessage.content
                  : conversation.lastMessage.content.text || ("type" in conversation.lastMessage.content
                    ? conversation.lastMessage.content.type === "photo" ? "Photo" : "Position partagée"
                    : "Mission partagée") }}
              </span>
            </span>
            <template v-if="conversation.unreadCount > 0">
              <Badge :value="conversation.unreadCount > 99 ? '99+' : conversation.unreadCount" severity="danger" class="ml-auto shrink-0" aria-hidden="true" />
              <span class="sr-only">{{ conversation.unreadCount }} {{ conversation.unreadCount === 1 ? 'message non lu' : 'messages non lus' }}</span>
            </template>
          </RouterLink>
          <p v-if="!matchingConversations.length" role="status" class="p-3 text-sm text-slate-600">
            Aucune conversation ne correspond à ce nom.
          </p>
        </div>
      </nav>
      <section v-if="current" class="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <header class="flex items-center gap-3 border-b border-slate-200 p-2">
          <div class="min-w-0 wrap-anywhere">
            <RouterLink
              v-if="recipientProfileLink" :to="recipientProfileLink"
              class="flex w-fit items-center gap-3 rounded-lg text-violet-900 hover:bg-violet-50 focus-visible:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2 p-1"
            >
              <PublicStudentAvatar :name="current.recipientName" :url="current.recipientAvatarUrl" class="size-11 text-sm" />
              <h2 class="min-w-0 wrap-anywhere text-lg font-bold">{{ current.recipientName || "Utilisateur" }}</h2>
            </RouterLink>
            <h2 v-else class="text-lg font-bold">{{ current.recipientName || "Utilisateur" }}</h2>
            <RouterLink
              v-if="missionLink" :to="missionLink"
              class="inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-violet-800 hover:bg-violet-50 focus-visible:bg-violet-50 focus-visible:outline-2"
              :class="{ 'ml-14': recipientProfileLink }"
            >{{ current.missionTitle }}</RouterLink>
            <p v-else class="text-sm text-slate-600" :class="{ 'ml-14': recipientProfileLink }">{{ current.missionTitle }}</p>
            <div class="mt-1" :class="{ 'ml-14': recipientProfileLink }">
              <MissionCategoryLabel :category-id="current.missionCategoryId" />
            </div>
          </div>
        </header>
        <div ref="transcript" class="grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain p-4" @scroll.passive="onTranscriptScroll">
          <Button
            v-if="hasOlder && history[0] && !historyError"
            :label="loading ? 'Chargement des messages précédents…' : 'Messages précédents'" size="small" text
            class="justify-self-center" :disabled="loading || !connected"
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
          <ol class="grid gap-3" aria-live="polite">
            <li
              v-for="(message, index) in history" :key="message.id"
              :data-message-id="message.id"
              :data-incoming-id="message.senderId === current.recipientId ? message.id : undefined"
              class="grid min-w-0 max-w-[95%] grid-cols-[1.5rem_minmax(0,1fr)] items-end gap-x-2 gap-y-1 text-sm"
              :class="message.senderId === userId ? 'justify-self-end' : 'justify-self-start'"
            >
              <PublicStudentAvatar
                v-if="message.senderId === current.recipientId && history[index + 1]?.senderId !== message.senderId"
                :name="current.recipientName"
                :url="current.recipientAvatarUrl"
                class="col-start-1 row-start-1 size-6 text-[0.6rem]"
              />
              <div
                class="relative col-start-2 row-start-1 grid min-w-0 cursor-pointer gap-1 rounded-2xl p-3"
                :class="message.senderId === userId ? 'bg-violet-100' : 'bg-slate-100'"
                @click="clickMessage($event, message.id)"
              >
                <button
                  type="button" class="pointer-events-none absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
                  :aria-label="expandedDates.has(message.id) ? 'Masquer la date du message' : 'Afficher la date du message'"
                  :aria-expanded="expandedDates.has(message.id)" @click.stop="toggleDate(message.id)"
                />
                <p v-if="typeof message.content === 'string'" class="whitespace-pre-wrap wrap-anywhere">{{ message.content }}</p>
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
                    class="flex items-center gap-3 rounded-xl border border-violet-200 bg-white p-3 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500"
                  >
                    <PhMapPin class="size-6 shrink-0 text-violet-800" aria-hidden="true" />
                    <span class="grid gap-1">
                      <strong>Position partagée</strong>
                      <span class="text-xs text-violet-800">Ouvrir dans Google Maps</span>
                    </span>
                  </a>
                  <p v-if="message.content.text" class="whitespace-pre-wrap wrap-anywhere">{{ message.content.text }}</p>
                </template>
                <template v-else>
                  <RouterLink
                    v-if="missionLink" :to="missionLink"
                    class="grid gap-1 rounded-xl border border-violet-200 bg-white p-3 hover:border-violet-400 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500"
                  >
                    <p class="inline-flex items-center gap-2 text-sm text-violet-800"><PhBriefcase class="size-4 shrink-0" aria-hidden="true" /> Mission partagée</p>
                    <h3 class="wrap-anywhere font-bold">{{ current.missionTitle }}</h3>
                    <MissionCategoryLabel :category-id="current.missionCategoryId" />
                    <MissionSchedule :location="current.missionLocation" :datetime="current.missionDatetime" />
                    <span class="w-fit rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900">{{ euro.format(Number(current.missionPrice)) }}</span>
                    <span class="inline-flex items-center gap-2 font-semibold text-violet-800">Voir la mission <PhArrowRight class="size-4 shrink-0" aria-hidden="true" /></span>
                  </RouterLink>
                  <article v-else class="grid gap-1 rounded-xl border border-violet-200 bg-white p-3">
                    <h3 class="wrap-anywhere font-bold">{{ current.missionTitle }}</h3>
                    <MissionCategoryLabel :category-id="current.missionCategoryId" />
                    <p class="text-slate-600">Cette mission a été retirée.</p>
                  </article>
                  <p v-if="message.content.text" class="whitespace-pre-wrap wrap-anywhere">{{ message.content.text }}</p>
                </template>
              </div>
              <div
                v-if="expandedDates.has(message.id)" class="col-start-2 w-0 text-xs text-slate-600"
                :class="{ 'justify-self-end': message.senderId === userId }"
              >
                <div class="flex w-max gap-x-2" :class="{ '-translate-x-full': message.senderId === userId }">
                  <time :datetime="message.createdAt">{{ date.format(new Date(message.createdAt)) }}</time>
                  <button
                    v-if="typeof message.content !== 'string' && 'type' in message.content && message.content.type === 'photo' && message.content.url"
                    type="button" class="text-violet-800 underline" @click="photoPreview = message.content.url"
                  >Agrandir la photo</button>
                </div>
              </div>
              <span v-if="message.senderId === userId && message.id === lastSeenMessageId" class="col-start-2 justify-self-end" :title="`Lu par ${current.recipientName || 'ton interlocuteur'}`">
                <PublicStudentAvatar :name="current.recipientName" :url="current.recipientAvatarUrl" class="size-5 text-[0.55rem]" />
                <span class="sr-only">Lu par {{ current.recipientName || "ton interlocuteur" }}</span>
              </span>
            </li>
          </ol>
        </div>
        <MessageComposer
          :key="current.id" v-model:draft="draft" v-model:photo="photo" v-model:location="sharedLocation"
          :connected="connected" :sending="sending" @send="send" @blur="stopWriting"
        >
          <p role="status" class="min-h-5 text-sm text-slate-600">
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
