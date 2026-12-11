<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { PhImage, PhMapPin, PhPaperPlaneRight, PhX } from "@phosphor-icons/vue";
import Message from "primevue/message";
import { locationMapUrl, type SharedLocation } from "../messaging";
import MessageInput from "./MessageInput.vue";

const draft = defineModel<string>("draft", { required: true });
const photo = defineModel<Blob | null>("photo", { required: true });
const location = defineModel<SharedLocation | null>("location", { required: true });
const props = defineProps<{ connected: boolean; sending: boolean }>();
const emit = defineEmits<{ send: []; blur: [] }>();
const fileInput = ref<HTMLInputElement>();
const preparing = ref(false);
const preview = ref("");
const photoError = ref("");
const locating = ref(false);
const locationError = ref("");
const maxBytes = 700 * 1024;
const photoTypes = ["image/jpeg", "image/png", "image/webp"];
let photoVersion = 0;
let locationVersion = 0;

watch(photo, (value, _, onCleanup) => {
  const url = value ? URL.createObjectURL(value) : "";
  preview.value = url;
  if (url) onCleanup(() => URL.revokeObjectURL(url));
});
onBeforeUnmount(() => {
  photoVersion++;
  locationVersion++;
});

function selectLocation() {
  locationError.value = "";
  if (!window.isSecureContext || !navigator.geolocation) {
    locationError.value = "La localisation est disponible sur une connexion sécurisée (HTTPS ou localhost).";
    return;
  }
  const version = ++locationVersion;
  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (version !== locationVersion) return;
      location.value = {
        latitude: Number(coords.latitude.toFixed(5)),
        longitude: Number(coords.longitude.toFixed(5)),
      };
      locating.value = false;
    },
    (error) => {
      if (version !== locationVersion) return;
      locating.value = false;
      locationError.value = error.code === 1
        ? "La localisation a été refusée. Tu peux l’autoriser dans les réglages du site."
        : "Impossible de trouver ta position. Réessaie.";
    },
    { timeout: 10000, maximumAge: 0 },
  );
}

function cancelLocation() {
  locationVersion++;
  locating.value = false;
  location.value = null;
}

async function preparePhoto(file: File) {
  if (!photoTypes.includes(file.type)) throw new Error("Choisis une photo JPEG, PNG ou WebP.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Choisis une photo de 20 Mo maximum.");
  const image = await createImageBitmap(file);
  try {
    if (file.size <= maxBytes && Math.max(image.width, image.height) <= 1600) return file;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Impossible de préparer cette photo.");
    for (const size of [1600, 1200, 800]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.8));
      if (blob?.size && blob.size <= maxBytes) return blob;
    }
    throw new Error("Cette photo reste trop volumineuse. Essaie une image plus petite.");
  } finally {
    image.close();
  }
}

async function selectPhoto(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  const version = ++photoVersion;
  preparing.value = true;
  photoError.value = "";
  try {
    const image = await preparePhoto(file);
    if (photoVersion === version) photo.value = image;
  } catch (error) {
    if (photoVersion === version) {
      photoError.value = error instanceof Error && !(error instanceof DOMException)
        ? error.message : "Impossible d’ouvrir cette photo.";
    }
  } finally {
    if (photoVersion === version) preparing.value = false;
  }
}

function submit() {
  if (!props.connected || props.sending || preparing.value || locating.value || (!draft.value.trim() && !photo.value && !location.value)) return;
  emit("send");
}
</script>

<template>
  <form class="grid gap-1.5 border-t border-violet-100 bg-white px-2.5 py-2 sm:px-3" @submit.prevent="submit">
    <slot />
    <Message v-if="photoError" severity="error">{{ photoError }}</Message>
    <Message v-if="locationError" severity="error">{{ locationError }}</Message>
    <p v-if="preparing" role="status" class="text-sm text-slate-600">Préparation de la photo…</p>
    <div v-if="locating || location" class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
      <a v-if="location" :href="locationMapUrl(location)" rel="noreferrer" class="inline-flex items-center gap-2 font-semibold hover:underline">
        <PhMapPin class="size-4 shrink-0" aria-hidden="true" /> Aperçu dans Google Maps
      </a>
      <span v-else role="status">Recherche de ta position…</span>
      <button
        type="button" :aria-label="locating ? 'Annuler la recherche de position' : 'Retirer la position'"
        :disabled="sending" class="grid size-7 place-items-center rounded-full hover:bg-violet-100 focus-visible:outline-2"
        @click="cancelLocation"
      ><PhX class="size-4" aria-hidden="true" /></button>
    </div>
    <div v-if="preview" class="relative w-fit rounded-xl border border-violet-100 bg-violet-50 p-1">
      <img :src="preview" alt="Photo à envoyer" class="h-20 max-w-36 rounded-lg object-cover" />
      <button
        type="button" aria-label="Retirer la photo" :disabled="sending"
        class="absolute -top-1 -right-1 grid size-6 place-items-center rounded-full bg-slate-900 text-white"
        @click="photo = null"
      >
        <PhX class="size-3" aria-hidden="true" />
      </button>
    </div>
    <div class="relative flex min-w-0 items-end gap-1.5">
      <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" class="hidden" @change="selectPhoto" />
      <button
        type="button" aria-label="Joindre une photo" title="Joindre une photo" :disabled="sending || preparing || locating || !!location"
          class="grid size-9 shrink-0 place-items-center self-center rounded-xl bg-violet-50 text-violet-700 enabled:hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-50"
        @click="fileInput?.click()"
      ><PhImage class="size-[18px]" aria-hidden="true" /></button>
      <button
        type="button" aria-label="Joindre ma position" title="Joindre ma position"
        :disabled="sending || preparing || locating || !!photo || !!location"
        class="grid size-9 shrink-0 place-items-center self-center rounded-xl bg-violet-50 text-violet-700 enabled:hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-50"
        @click="selectLocation"
      ><PhMapPin class="size-[18px]" aria-hidden="true" /></button>
      <MessageInput v-model="draft" submit-on-enter :disabled="sending" @submit="submit" @blur="emit('blur')" />
      <button
        type="submit" :aria-label="sending ? 'Envoi en cours' : 'Envoyer le message'"
        :aria-busy="sending" :disabled="!connected || sending || preparing || locating || (!draft.trim() && !photo && !location)"
        class="grid size-9 shrink-0 place-items-center self-center rounded-xl bg-violet-700 text-white enabled:hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 disabled:bg-violet-100 disabled:text-violet-500"
      >
        <span v-if="sending" class="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true"></span>
        <PhPaperPlaneRight v-else class="size-[18px]" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>
