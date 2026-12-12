<script setup lang="ts">
import { useToast } from "primevue/usetoast";
import { noticeDetail, noticeTitle, useNotifications, type UserNotice } from "./stores/notifications";
import { PhList } from "@phosphor-icons/vue";
import Badge from "primevue/badge";
import { onMounted, onUnmounted, ref, watch } from "vue";
import { RouterView, useRoute, useRouter } from "vue-router";
import Button from "primevue/button";
import Drawer from "primevue/drawer";
import AccountSidebar from "./components/AccountSidebar.vue";
import SiteBrand from "./components/SiteBrand.vue";
import { useMessagingSocket, type ChatMessage, type ReadReceipt } from "./messaging";
import { Routes } from "./router";
import { useAccountStore } from "./stores/account";
import { useSessionStore } from "./stores/session";
import { useMessagingCache } from "./stores/messagingCache";

const account = useAccountStore();
const sessionStore = useSessionStore();
const route = useRoute();
const router = useRouter();
const desktopQuery = window.matchMedia("(min-width: 1024px)");
const desktop = ref(desktopQuery.matches);
const drawerOpen = ref(false);
const messaging = useMessagingSocket();
const notifications = useNotifications();
const toast = useToast();

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let pending: UserNotice[] = [];

function clearPending() {
  clearTimeout(toastTimer);
  toastTimer = undefined;
  pending = [];
}

watch(() => sessionStore.session, () => {
  clearPending();
  void notifications.refresh();
}, { immediate: true, flush: "sync" });
watch(() => notifications.open, open => { if (open) clearPending(); });
onUnmounted(clearPending);
messaging.on("notification:read", () => void notifications.refresh());
messaging.on("notification:new", (item: UserNotice) => {
  if (item.type === "ACCOUNT_VERIFIED") account.studentVerification = "VERIFIED";
  if (item.type === "ACCOUNT_MANUAL_REVIEW") account.studentVerification = "MANUAL_REVIEW";
  if (item.type === "ACCOUNT_REJECTED") account.studentVerification = "REJECTED";
  if (!notifications.receive(item) || notifications.open || document.hidden) return;
  pending.push(item);
  if (toastTimer !== undefined) return;
  toastTimer = setTimeout(() => {
    const items = pending;
    clearPending();
    const first = items[0];
    if (!first || notifications.open || document.hidden) return;
    const submissions = items.every(notice => notice.type === "APPLICATION_RECEIVED");
    const missionId = "missionId" in first.data ? first.data.missionId : undefined;
    const sameMission = items.every(notice => "missionId" in notice.data && notice.data.missionId === missionId);
    toast.add({
      group: "messaging", severity: "info", life: 5000,
      summary: items.length === 1 ? noticeTitle(first)
        : submissions ? `${items.length} nouvelles candidatures` : `${items.length} nouvelles notifications`,
      detail: items.length === 1 || sameMission
        ? noticeDetail(first) : "Consultez vos notifications pour voir le détail.",
    });
  }, 15_000);
});

const messagingCache = useMessagingCache();
const unreadCount = ref(0);
let messagingUserId: string | undefined;
let unreadVersion = 0;
let unreadTimer: ReturnType<typeof setTimeout> | undefined;
let listTimer: ReturnType<typeof setTimeout> | undefined;
let cacheTimer: ReturnType<typeof setInterval> | undefined;
let signingOut = false;

function refreshUnread() {
  if (!messaging.connected.value) return;
  const version = ++unreadVersion;
  clearTimeout(unreadTimer);
  unreadTimer = setTimeout(async () => {
    try {
      const { count, userId } = await messaging.request("message:unread", {});
      if (version !== unreadVersion) return;
      messagingUserId = userId;
      unreadCount.value = count;
    } catch {
      // Keep the last count and refresh it when the connection resumes.
    }
  }, 80);
}

function refreshConversations() {
  if (messaging.connected.value) {
    void messagingCache.refreshList((cursor) => messaging.request("conversation:list", { cursor }));
  }
}

function conversationsChanged() {
  messagingCache.invalidateList();
  clearTimeout(listTimer);
  listTimer = setTimeout(refreshConversations, 80);
}

watch(messaging.connected, (online) => {
  if (online) {
    refreshUnread();
    refreshConversations();
    void notifications.refresh();
  }
  else {
    unreadVersion++;
    clearTimeout(unreadTimer);
    clearTimeout(listTimer);
  }
});
messaging.on("message:new", (message: ChatMessage) => {
  messagingCache.receiveMessage(message);
  conversationsChanged();
  if (message.senderId !== messagingUserId) refreshUnread();
});
messaging.on("message:read", (receipt: ReadReceipt) => {
  messagingCache.receiveRead(receipt);
  conversationsChanged();
  if (!messagingUserId || receipt.userId === messagingUserId) refreshUnread();
});
messaging.on("conversation:new", conversationsChanged);
messaging.on("conversation:updated", conversationsChanged);
watch(() => route.name, (name) => {
  if (name === Routes.MESSAGES.name) refreshConversations();
});

function resize(event: MediaQueryListEvent) {
  desktop.value = event.matches;
  if (desktop.value) drawerOpen.value = false;
}

onMounted(() => {
  desktopQuery.addEventListener("change", resize);
  cacheTimer = setInterval(() => {
    if (!messagingCache.isFresh()) refreshConversations();
  }, 5_000);
});
onUnmounted(() => {
  unreadVersion++;
  clearTimeout(unreadTimer);
  clearTimeout(listTimer);
  clearInterval(cacheTimer);
  desktopQuery.removeEventListener("change", resize);
  account.reset();
});

watch(() => sessionStore.session, (session, _, onCleanup) => {
  unreadVersion++;
  clearTimeout(unreadTimer);
  clearTimeout(listTimer);
  unreadCount.value = 0;
  messagingUserId = undefined;
  account.reset();
  if (!session) {
    if (!signingOut && route.meta.requiresSession) {
      void router.replace({
        name: Routes.LOGIN.name,
        query: {
          redirect: String(route.name),
          mission: route.name === Routes.MISSION_DETAILS.name ? route.params.id : undefined,
        },
      });
    }
    return;
  }
  messaging.connect();
  const request = new AbortController();
  onCleanup(() => request.abort());
  void account.load(request.signal);
}, { immediate: true });

watch(() => route.fullPath, () => { drawerOpen.value = false; });

function signOut() {
  signingOut = true;
  drawerOpen.value = false;
  sessionStore.signOut();
  return router.replace({ name: Routes.HOME.name });
}
</script>

<template>
  <div
    v-if="sessionStore.session || route.meta.requiresSession"
    class="min-h-dvh bg-violet-50 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]"
    :class="{ 'account-messaging grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden lg:grid-rows-[minmax(0,1fr)]': route.name === Routes.MESSAGES.name }"
  >
    <span role="status" class="sr-only">
      {{ unreadCount ? `${unreadCount} message${unreadCount === 1 ? '' : 's'} non lu${unreadCount === 1 ? '' : 's'}` : "" }}
    </span>
    <aside v-if="desktop" class="sticky top-0 h-dvh min-w-0 overflow-x-hidden overflow-y-auto border-r border-violet-100">
      <AccountSidebar :unread-count="unreadCount" @sign-out="signOut" />
    </aside>
    <template v-else>
      <header class="sticky top-0 z-30 flex items-center justify-between border-b border-violet-100 bg-white px-4 py-2">
        <SiteBrand class="text-sm font-bold text-violet-900" />
        <Button
          label="Menu"
          outlined
          size="small"
          aria-haspopup="dialog"
          :aria-expanded="drawerOpen"
          @click="drawerOpen = true"
        >
          <template #default>
            <PhList class="size-4 shrink-0" aria-hidden="true" />
            <span>Menu</span>
            <Badge v-if="unreadCount" :value="unreadCount > 99 ? '99+' : unreadCount" severity="danger" aria-hidden="true" />
          </template>
        </Button>
      </header>
      <Drawer
        v-model:visible="drawerOpen"
        aria-label="Menu du compte"
        :show-close-icon="false"
        position="left"
        :style="{ width: 'min(20rem, 92vw)' }"
        :pt="{
          header: { class: 'hidden!' },
          content: { class: 'min-w-0 flex-1', style: { overflowX: 'hidden', padding: 0 } },
        }"
      >
        <AccountSidebar :unread-count="unreadCount" @navigate="drawerOpen = false" @sign-out="signOut" />
      </Drawer>
    </template>
    <div class="min-h-0 min-w-0">
      <RouterView />
    </div>
  </div>
  <RouterView v-else />
</template>

<style>
html:has(.account-messaging),
body:has(.account-messaging),
#app:has(.account-messaging) {
  height: 100dvh;
  margin: 0;
  overflow: clip;
}
</style>
