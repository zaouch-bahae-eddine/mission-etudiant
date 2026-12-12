<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { PhBell, PhCheckCircle, PhClipboardText, PhClock, PhShieldCheck, PhShieldWarning } from "@phosphor-icons/vue";
import Badge from "primevue/badge";
import Popover from "primevue/popover";
import { Routes, verificationAnchor } from "../router";
import { noticeDetail, noticeTitle, useNotifications, type UserNotice } from "../stores/notifications";

const emit = defineEmits<{ navigate: [] }>();
const notices = useNotifications();
const panel = ref<InstanceType<typeof Popover>>();
const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

function noticeIcon(item: UserNotice) {
  if (item.type === "ACCOUNT_MANUAL_REVIEW") return PhClock;
  if (item.type === "ACCOUNT_VERIFIED") return PhShieldCheck;
  if (item.type === "ACCOUNT_REJECTED") return PhShieldWarning;
  return item.type === "APPLICATION_ACCEPTED" ? PhCheckCircle : PhClipboardText;
}

function destination(item: UserNotice) {
  if ("verificationId" in item.data) {
    return { name: Routes.PROFILE.name, hash: item.type === "ACCOUNT_VERIFIED" ? "" : verificationAnchor };
  }
  const author = ["APPLICATION_RECEIVED", "APPLICATION_WITHDRAWN"].includes(item.type);
  return {
    name: author ? Routes.MY_MISSIONS.name : Routes.APPLICATIONS.name,
    query: { mission: String(item.data.missionId), notification: item.id },
  };
}

function show() {
  notices.open = true;
  void notices.refresh();
}

onBeforeUnmount(() => { notices.open = false; });
</script>

<template>
  <button
    type="button"
    class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2"
    :class="notices.open ? 'bg-violet-100 text-violet-900' : 'text-slate-800'"
    :aria-expanded="notices.open" aria-haspopup="dialog" @click="panel?.toggle($event)"
  >
    <PhBell class="size-5 shrink-0" aria-hidden="true" />
    Notifications
    <template v-if="notices.unread">
      <Badge :value="notices.unread > 99 ? '99+' : notices.unread" severity="danger" class="ml-auto" aria-hidden="true" />
      <span class="sr-only">{{ notices.unread }} {{ notices.unread === 1 ? 'notification non lue' : 'notifications non lues' }}</span>
    </template>
  </button>
  <Popover ref="panel" :base-z-index="1200" aria-label="Notifications" class="w-[min(23rem,calc(100vw-2rem))]" @show="show" @hide="notices.open = false">
    <div class="grid gap-3 text-sm text-slate-950">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-bold">Notifications</h2>
        <button v-if="notices.unread" type="button" class="cursor-pointer text-xs font-semibold text-violet-800 hover:underline" @click="notices.mark()">Tout marquer comme lu</button>
      </div>
      <div class="flex gap-2">
        <button
          v-for="filter in [false, true]" :key="String(filter)" type="button"
          class="cursor-pointer rounded-full px-3 py-1.5 font-medium text-violet-900 hover:bg-violet-100"
          :class="{ 'bg-violet-100': filter === notices.unreadOnly }" :aria-pressed="filter === notices.unreadOnly"
          @click="notices.unreadOnly = filter; notices.items = []; notices.load()"
        >{{ filter ? "Non lues" : "Toutes" }}</button>
      </div>
      <div class="max-h-[min(50dvh,26rem)] overflow-y-auto" :aria-busy="notices.loading">
        <p v-if="notices.error" role="alert" class="p-2 text-red-700">
          {{ notices.error }} <button type="button" class="cursor-pointer underline" @click="notices.refresh()">Actualiser</button>
        </p>
        <p v-else-if="!notices.items.length" role="status" class="py-5 text-center text-slate-600">
          {{ notices.loading ? "Chargement…" : notices.unreadOnly ? "Tout est lu !" : "Aucune notification pour le moment." }}
        </p>
        <RouterLink
          v-for="item in notices.items" :key="item.id" :to="destination(item)"
          class="mb-1 flex items-start gap-3 rounded-xl p-3 hover:bg-violet-100 focus-visible:outline-offset-[-2px]"
          :class="{ 'bg-violet-50': !item.readAt }"
          @click="panel?.hide(); emit('navigate'); if (!item.readAt) notices.mark(item.id)"
        >
          <component :is="noticeIcon(item)" weight="duotone" :size="22" class="shrink-0 text-violet-700" aria-hidden="true" />
          <span class="grid min-w-0 flex-1 gap-1">
            <strong>{{ noticeTitle(item) }}</strong>
            <span class="wrap-anywhere" :class="'missionTitle' in item.data ? 'text-mission-title' : 'text-slate-700'">{{ noticeDetail(item) }}</span>
            <time :datetime="item.createdAt" class="text-xs text-slate-500">{{ date.format(new Date(item.createdAt)) }}</time>
          </span>
          <span v-if="!item.readAt" class="mt-2 size-2 shrink-0 rounded-full bg-violet-600"><span class="sr-only">Non lue</span></span>
        </RouterLink>
        <button v-if="notices.cursor" type="button" class="w-full cursor-pointer py-2 font-semibold text-violet-800 hover:underline" :disabled="notices.loading" @click="notices.load(true)">Voir plus</button>
      </div>
    </div>
  </Popover>
</template>
