<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import Button from "primevue/button";
import Card from "primevue/card";
import Message from "primevue/message";
import StudentVerificationPage from "./StudentVerificationPage.vue";
import { useSessionStore } from "./stores/session";

type Profile = { firstName: string; lastName: string; email: string };

const sessionStore = useSessionStore();
const router = useRouter();
const profile = ref<Profile>();
const error = ref("");
const request = new AbortController();

onMounted(async () => {
  const session = sessionStore.session;
  if (!session) return;

  try {
    const response = await fetch(import.meta.env.BASE_URL + "api/users/me", {
      headers: { Authorization: "Bearer " + session.accessToken },
      signal: request.signal,
    });
    if (response.status === 401) {
      if (sessionStore.session === session) {
        sessionStore.signOut();
        await router.replace({ name: "login" });
      }
      return;
    }
    if (!response.ok) throw new Error();
    profile.value = await response.json();
  } catch {
    if (!request.signal.aborted) {
      error.value = "Impossible de charger les informations du profil.";
    }
  }
});

onUnmounted(() => request.abort());

function signOut() {
  sessionStore.signOut();
  return router.replace({ name: "home" });
}
</script>

<template>
  <main class="min-h-screen bg-violet-50 px-5 py-10 text-slate-900 sm:py-16">
    <div class="mx-auto grid max-w-2xl gap-6">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <RouterLink class="font-semibold text-violet-800 hover:underline" :to="{ name: 'home' }">
          ← Retour à l’accueil
        </RouterLink>
        <Button label="Se déconnecter" size="small" outlined @click="signOut" />
      </header>

      <Card>
        <template #title><h1 class="text-2xl font-bold">Mon profil</h1></template>
        <template #content>
          <dl v-if="profile" class="grid gap-3">
            <div>
              <dt class="text-sm font-semibold text-slate-600">Nom complet</dt>
              <dd>{{ profile.firstName }} {{ profile.lastName }}</dd>
            </div>
            <div>
              <dt class="text-sm font-semibold text-slate-600">Adresse e-mail</dt>
              <dd class="break-all">{{ profile.email }}</dd>
            </div>
            <div>
              <dt class="text-sm font-semibold text-slate-600">Type de compte</dt>
              <dd>{{ sessionStore.session?.role === "student" ? "Étudiant" : "Particulier" }}</dd>
            </div>
          </dl>
          <Message v-else-if="error" severity="error">{{ error }}</Message>
          <p v-else role="status">Chargement du profil…</p>
        </template>
      </Card>

      <StudentVerificationPage v-if="sessionStore.session?.role === 'student'" embedded />
    </div>
  </main>
</template>
