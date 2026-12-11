<script setup lang="ts">
import { PhArrowLeft, PhSignIn, PhUserCircle, PhUserSwitch } from "@phosphor-icons/vue";
import { computed, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import Button from "primevue/button";
import Card from "primevue/card";
import InputText from "primevue/inputtext";
import Message from "primevue/message";
import Password from "primevue/password";
import GoogleSignIn from "./GoogleSignIn.vue";
import PageHeader from "./components/PageHeader.vue";
import { useSessionStore } from "./stores/session";
import { Routes } from "./router";

const sessionStore = useSessionStore();
const route = useRoute();
const router = useRouter();
const verificationDestination = computed(() => {
  const redirect = route.query.redirect;
  const allowed = [Routes.STUDENT_VERIFICATION, Routes.PROFILE, Routes.AVAILABILITY, Routes.MISSIONS,
    Routes.MY_MISSIONS, Routes.APPLICATIONS, Routes.MESSAGES, Routes.MISSION_DETAILS];
  return typeof redirect === "string" && allowed.some(({ name }) => name === redirect) ? redirect : null;
});
const email = ref("");
const password = ref("");
const loading = ref(false);
const error = ref("");

async function authenticate(login: () => Promise<void>) {
  const destination = verificationDestination.value ?? Routes.MISSIONS.name;
  if (loading.value) return;

  loading.value = true;
  error.value = "";
  try {
    await login();
    password.value = "";
    const mission = route.query.mission;
    if (destination === Routes.MISSION_DETAILS.name) {
      await router.replace(typeof mission === "string" && /^[1-9]\d{0,9}$/.test(mission)
        ? { name: destination, params: { id: mission } }
        : { name: Routes.MISSIONS.name });
    } else {
      await router.replace({ name: destination });
    }
  } catch (failure) {
    error.value = failure instanceof Error && !(failure instanceof TypeError || failure instanceof SyntaxError)
      ? failure.message
      : "La connexion est indisponible pour le moment.";
  } finally {
    loading.value = false;
  }
}

function submit() {
  return authenticate(() => sessionStore.login(email.value.trim(), password.value));
}

function submitGoogle(token: string) {
  return authenticate(() => sessionStore.loginWithGoogle(token));
}

function signOut() {
  sessionStore.signOut();
  error.value = "";
  password.value = "";
}
</script>

<template>
  <main class="grid min-h-screen place-items-center bg-violet-50/60 px-5 py-12">
    <div class="w-full max-w-md">
      <RouterLink class="mb-5 inline-flex items-center gap-2 font-semibold text-violet-800 hover:underline" to="/">
        <PhArrowLeft class="size-4 shrink-0" aria-hidden="true" /> Retour à l’accueil
      </RouterLink>

      <PageHeader title="Connexion" :show-mascot="false" class="mb-4" />
      <Card>
        <template #content>
          <div v-if="sessionStore.session" class="grid justify-items-start gap-4">
            <Message severity="success">
              Vous êtes connecté.
            </Message>
            <Button :as="RouterLink" :pt="{ root: { to: { name: 'profile' } } }" label="Mon profil">
              <template #icon><PhUserCircle class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
            <Button label="Changer de compte" outlined :pt="{ root: { onClick: signOut } }">
              <template #icon><PhUserSwitch class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
          <form v-else class="grid gap-5" @submit.prevent="submit">
            <div class="grid gap-2">
              <label for="login-email" class="font-medium">Adresse e-mail</label>
              <InputText id="login-email" v-model="email" type="email" autocomplete="username" fluid required />
            </div>
            <div class="grid gap-2">
              <label for="login-password" class="font-medium">Mot de passe</label>
              <Password v-model="password" input-id="login-password"
                :input-props="{ autocomplete: 'current-password', required: true }" :feedback="false" toggle-mask
                fluid />
            </div>
            <GoogleSignIn :disabled="loading" @credential="submitGoogle" />
            <Message v-if="error" severity="error" role="alert">{{ error }}</Message>
            <Button :pt="{ root: { type: 'submit' } }" label="Se connecter" :loading="loading" fluid>
              <template #icon><PhSignIn class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </form>
        </template>
      </Card>
    </div>
  </main>
</template>
