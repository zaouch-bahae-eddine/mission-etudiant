<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import Dialog from "primevue/dialog";
import PublicStudentAvatar from "./PublicStudentAvatar.vue";
import { Routes } from "../router";

withDefaults(defineProps<{
  id: number;
  name: string | null;
  avatarUrl: string | null;
  hasPublicProfile: boolean;
  heading?: string;
}>(), { heading: "Auteur de la mission" });
const visible = ref(false);
const router = useRouter();
</script>

<template>
  <component
    :is="hasPublicProfile ? 'a' : 'button'"
    v-bind="hasPublicProfile
      ? { href: router.resolve({ name: Routes.PUBLIC_STUDENT.name, params: { id } }).href }
      : { type: 'button', 'aria-haspopup': 'dialog' }"
    class="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg text-left text-sm font-semibold text-violet-900 hover:bg-violet-50 focus-visible:outline-2 p-1"
    @click="!hasPublicProfile && (visible = true)"
  >
    <PublicStudentAvatar class="size-9" :name="name ?? ''" :url="avatarUrl" />
    <span class="min-w-0 wrap-anywhere">{{ name || heading }}</span>
  </component>
  <Dialog v-model:visible="visible" :header="heading" modal class="w-[min(94vw,28rem)]">
    <div class="grid gap-3">
      <div class="flex items-center gap-3">
        <PublicStudentAvatar class="size-12" :name="name ?? ''" :url="avatarUrl" />
        <p class="wrap-anywhere font-semibold">{{ name || "Nom indisponible" }}</p>
      </div>
      <p class="text-sm text-slate-600">Cet auteur n’a pas de profil étudiant public.</p>
    </div>
  </Dialog>
</template>
