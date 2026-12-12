<script setup lang="ts">
import { computed } from "vue";
import { PhBriefcase, PhCalendarDots, PhChatsCircle, PhClipboardText, PhFolderSimple, PhShieldCheck, PhSignOut, PhUserCircle } from "@phosphor-icons/vue";
import { RouterLink } from "vue-router";
import Badge from "primevue/badge";
import { Routes, verificationAnchor } from "../router";
import { useAccountStore } from "../stores/account";
import PublicStudentAvatar from "./PublicStudentAvatar.vue";
import NotificationBell from "./NotificationBell.vue";
import SiteBrand from "./SiteBrand.vue";
import VerifiedProfileBadge from "./VerifiedProfileBadge.vue";

const emit = defineEmits<{ navigate: []; signOut: [] }>();
defineProps<{ unreadCount: number }>();
const account = useAccountStore();
const name = computed(() => [account.profile?.firstName, account.profile?.lastName].filter(Boolean).join(" "));
const links = [
  { route: Routes.MISSIONS.name, label: "Trouver une mission", icon: PhBriefcase },
  { route: Routes.APPLICATIONS.name, label: "Mes candidatures", icon: PhClipboardText },
  { route: Routes.MY_MISSIONS.name, label: "Mes missions publiées", icon: PhFolderSimple },
  { route: Routes.MESSAGES.name, label: "Messagerie", icon: PhChatsCircle },
  { route: Routes.AVAILABILITY.name, label: "Mes disponibilités", icon: PhCalendarDots },
];
</script>

<template>
  <div class="flex min-h-full min-w-0 flex-col gap-6 bg-white px-5 py-5 text-slate-950">
    <RouterLink class="mx-auto w-fit rounded-md text-base font-bold text-violet-900 hover:underline" :to="{ name: Routes.HOME.name }" @click="emit('navigate')">
      <SiteBrand stacked />
    </RouterLink>

    <div class="grid min-w-0 gap-2 rounded-2xl bg-violet-50 p-4">
      <div class="flex min-w-0 items-center gap-2">
        <RouterLink
          class="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-slate-950 hover:text-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2"
          :to="{ name: Routes.PROFILE.name }"
          @click="emit('navigate')"
        >
          <span class="relative inline-flex shrink-0">
            <PublicStudentAvatar class="size-11" :name="name" :url="account.profile?.avatarUrl ?? null" />
            <VerifiedProfileBadge v-if="account.studentVerification === 'VERIFIED'" overlay />
          </span>
          <span class="grid min-w-0 gap-0.5">
            <span v-if="name" class="wrap-anywhere font-bold">{{ name }}</span>
            <span class="text-sm font-medium text-violet-700">Voir mon profil</span>
          </span>
        </RouterLink>
      </div>
      <RouterLink
        v-if="account.studentVerification !== undefined && account.studentVerification !== 'VERIFIED'"
        :to="{ name: Routes.PROFILE.name, hash: verificationAnchor }"
        class="inline-flex w-fit items-center gap-2 rounded-md py-1 text-sm font-semibold text-violet-800 hover:bg-violet-100 focus-visible:outline-2"
        @click="emit('navigate')"
      ><PhShieldCheck class="size-4 shrink-0" aria-hidden="true" weight="fill" /> Vérifier mon compte</RouterLink>
    </div>

    <nav class="grid gap-1" aria-label="Espace personnel">
      <template v-for="link in links" :key="link.route">
        <NotificationBell v-if="link.route === Routes.MESSAGES.name" @navigate="emit('navigate')" />
        <RouterLink
          :to="{ name: link.route }"
          class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2"
          active-class="bg-violet-100 text-violet-900"
          @click="emit('navigate')"
        >
          <component :is="link.icon" class="size-5 shrink-0" aria-hidden="true" />
          {{ link.label }}
          <template v-if="link.route === Routes.MESSAGES.name && unreadCount">
            <Badge :value="unreadCount > 99 ? '99+' : unreadCount" severity="danger" class="ml-auto" aria-hidden="true" />
            <span class="sr-only"> {{ unreadCount }} {{ unreadCount === 1 ? 'message non lu' : 'messages non lus' }}</span>
          </template>
        </RouterLink>
      </template>
    </nav>

    <div class="mt-auto border-t border-slate-200 pt-4">
      <RouterLink v-slot="{ href }" :to="{ name: Routes.HOME.name }" custom>
        <a
          :href="href"
          class="flex items-center justify-center gap-2 rounded-xl bg-red-700 px-3 py-2.5 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
          @click.prevent="emit('signOut')"
        ><PhSignOut class="size-4 shrink-0" aria-hidden="true" /> Se déconnecter</a>
      </RouterLink>
    </div>
  </div>
</template>
