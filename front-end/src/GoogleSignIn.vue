<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import Button from "primevue/button";
import Message from "primevue/message";

type Identity = {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(element: HTMLElement, options: { theme: string; size: string; locale: string }): void;
};

defineProps<{ disabled: boolean }>();
const emit = defineEmits<{ credential: [token: string] }>();
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
console.log("envs", import.meta.env);
const container = ref<HTMLElement>();
const loadFailed = ref(false);

let script: HTMLScriptElement | undefined;

function render() {
  const identity = (window as Window & { google?: { accounts?: { id?: Identity } } }).google?.accounts?.id;
  if (!clientId || !container.value) return;
  if (!identity) {
    loadFailed.value = true;
    return;
  }

  identity.initialize({
    client_id: clientId,
    callback: ({ credential }) => {
      console.log("Google Credential:", credential);
      if (container.value) emit("credential", credential);
    },
  });

  identity.renderButton(container.value, { theme: "outline", size: "large", locale: "fr" });
}

onMounted(() => {
  console.log("Google Client ID:", clientId);
  if (!clientId) return;
  if ("google" in window) {
    render();
    return;
  }
  script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.onload = render;
  script.onerror = () => { loadFailed.value = true; };
  document.head.append(script);
});

onUnmounted(() => script?.remove());
</script>

<template>
  <div class="grid gap-3 border-t border-violet-200 pt-5">
    <template v-if="clientId && !loadFailed">
      <div v-show="!disabled" ref="container"></div>
    </template>
    <template v-else>
      <Button label="Se connecter avec Google" severity="secondary" outlined disabled />
      <Message severity="secondary">La connexion Google est actuellement indisponible.</Message>
    </template>
  </div>
</template>
