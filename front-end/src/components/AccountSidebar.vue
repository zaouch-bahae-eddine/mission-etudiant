<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { Routes } from "../router";
import { useAccountStore } from "../stores/account";
import PublicStudentAvatar from "./PublicStudentAvatar.vue";
import SiteBrand from "./SiteBrand.vue";
import VerifiedProfileBadge from "./VerifiedProfileBadge.vue";

const emit = defineEmits<{ navigate: []; signOut: [] }>();
const account = useAccountStore();
const name = computed(() => [account.profile?.firstName, account.profile?.lastName].filter(Boolean).join(" "));
const links = [
  { route: Routes.APPLICATIONS.name, label: "Mes candidatures" },
  { route: Routes.MISSIONS.name, label: "Fil des missions" },
  { route: Routes.MESSAGES.name, label: "Messagerie" },
  { route: Routes.MY_MISSIONS.name, label: "Mes missions créées" },
];
</script>

<template>
  <div class="flex min-h-full min-w-0 flex-col gap-6 bg-white px-5 py-5 text-slate-950">
    <RouterLink class="w-fit rounded-md text-sm font-bold text-violet-900 hover:underline" :to="{ name: Routes.HOME.name }" @click="emit('navigate')">
      <SiteBrand />
    </RouterLink>

    <div class="grid min-w-0 gap-2 rounded-2xl bg-violet-50 p-4">
      <div class="flex min-w-0 items-center gap-2">
        <RouterLink
          class="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-slate-950 hover:text-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2"
          :to="{ name: Routes.PROFILE.name }"
          @click="emit('navigate')"
        >
          <PublicStudentAvatar class="size-11" :name="name" :url="account.profile?.avatarUrl ?? null" />
          <span class="min-w-0 wrap-anywhere font-bold">{{ name || "Mon profil" }}</span>
        </RouterLink>
        <VerifiedProfileBadge v-if="account.studentVerification === 'VERIFIED'" align="end" />
      </div>
      <p v-if="account.profile?.email" class="break-all text-sm text-slate-700">{{ account.profile.email }}</p>
      <p v-if="account.profile?.city" class="wrap-anywhere text-sm text-slate-600">{{ account.profile.city }}</p>
    </div>

    <nav class="grid gap-1" aria-label="Espace personnel">
      <RouterLink
        v-for="link in links"
        :key="link.route"
        :to="{ name: link.route }"
        class="rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2"
        active-class="bg-violet-100 text-violet-900"
        @click="emit('navigate')"
      >{{ link.label }}</RouterLink>
    </nav>

    <div class="mt-auto border-t border-slate-200 pt-4">
      <RouterLink v-slot="{ href }" :to="{ name: Routes.HOME.name }" custom>
        <a
          :href="href"
          class="block rounded-xl bg-red-700 px-3 py-2.5 text-center text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
          @click.prevent="emit('signOut')"
        >Se déconnecter</a>
      </RouterLink>
    </div>
  </div>
</template>
