<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { PhImage, PhMapPin, PhPaperPlaneRight, PhSmiley, PhX } from "@phosphor-icons/vue";
import Message from "primevue/message";
import { locationMapUrl, type SharedLocation } from "../messaging";

const draft = defineModel<string>("draft", { required: true });
const photo = defineModel<Blob | null>("photo", { required: true });
const location = defineModel<SharedLocation | null>("location", { required: true });
const props = defineProps<{ connected: boolean; sending: boolean }>();
const emit = defineEmits<{ send: []; blur: [] }>();
const fileInput = ref<HTMLInputElement>();
const textInput = ref<HTMLTextAreaElement>();
const emojiButton = ref<HTMLButtonElement>();
const showEmojis = ref(false);
const preparing = ref(false);
const preview = ref("");
const photoError = ref("");
const locating = ref(false);
const locationError = ref("");
const maxBytes = 700 * 1024;
const photoTypes = ["image/jpeg", "image/png", "image/webp"];
const emojis = ["😀", "😄", "😂", "🥰", "😍", "😊", "😉", "🤔", "😅", "😮", "😢", "😎", "🙌", "👏", "👍", "🙏", "👋", "💪", "❤️", "💜", "🎉", "✨", "✅", "📅"];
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

function closeEmojis() {
  if (!showEmojis.value) return;
  showEmojis.value = false;
  emojiButton.value?.focus();
}

async function insertEmoji(emoji: string) {
  const input = textInput.value;
  if (!input) return;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const result = draft.value.slice(0, start) + emoji + draft.value.slice(end);
  if (result.length > 4000) return;
  draft.value = result;
  showEmojis.value = false;
  await nextTick();
  input.focus();
  input.setSelectionRange(start + emoji.length, start + emoji.length);
}

function submit() {
  if (!props.connected || props.sending || preparing.value || locating.value || (!draft.value.trim() && !photo.value && !location.value)) return;
  showEmojis.value = false;
  emit("send");
}
</script>

<template>
  <form class="grid gap-2 border-t border-slate-200 bg-white p-3 sm:p-4" @submit.prevent="submit" @keydown.esc="closeEmojis">
    <slot />
    <Message v-if="photoError" severity="error">{{ photoError }}</Message>
    <Message v-if="locationError" severity="error">{{ locationError }}</Message>
    <p v-if="preparing" role="status" class="text-sm text-slate-600">Préparation de la photo…</p>
    <div v-if="locating || location" class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
      <a v-if="location" :href="locationMapUrl(location)" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 font-semibold hover:underline">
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
    <div class="relative flex min-w-0 items-end gap-2">
      <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" class="hidden" @change="selectPhoto" />
      <button
        type="button" aria-label="Joindre une photo" title="Joindre une photo" :disabled="sending || preparing || locating || !!location"
          class="grid size-10 shrink-0 place-items-center rounded-full bg-violet-50 text-violet-800 hover:bg-violet-100 disabled:opacity-50"
        @click="fileInput?.click()"
      ><PhImage class="size-5" aria-hidden="true" /></button>
      <button
        type="button" aria-label="Joindre ma position" title="Joindre ma position"
        :disabled="sending || preparing || locating || !!photo || !!location"
        class="grid size-10 shrink-0 place-items-center rounded-full bg-violet-50 text-violet-800 hover:bg-violet-100 disabled:opacity-50"
        @click="selectLocation"
      ><PhMapPin class="size-5" aria-hidden="true" /></button>
      <div class="flex min-w-0 flex-1 items-end rounded-3xl bg-slate-100 focus-within:ring-2 focus-within:ring-violet-300">
        <textarea
          ref="textInput" v-model="draft" rows="1" maxlength="4000" aria-label="Ton message"
          placeholder="Écris un message…" class="min-h-10 max-h-32 min-w-0 flex-1 resize-none rounded-3xl bg-transparent px-3 py-2 text-base outline-none [field-sizing:content]"
          @blur="emit('blur')"
          @keydown.enter="(event) => { if (!event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); } }"
        />
        <button
          ref="emojiButton" type="button" aria-label="Choisir un émoji" title="Choisir un émoji"
          :aria-expanded="showEmojis"
          class="grid size-10 shrink-0 place-items-center rounded-full text-xl leading-none text-violet-800 hover:bg-violet-100"
          @click="showEmojis = !showEmojis"
        ><PhSmiley class="size-5" aria-hidden="true" /></button>
      </div>
      <div v-if="showEmojis" role="group" aria-label="Émojis" class="absolute right-0 bottom-full z-10 mb-2 grid grid-cols-6 gap-1 rounded-2xl border border-violet-200 bg-white p-2 shadow-lg">
        <button
          v-for="emoji in emojis" :key="emoji" type="button"
          class="grid size-8 place-items-center rounded-lg text-lg hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-500"
          @click="insertEmoji(emoji)"
        >{{ emoji }}</button>
      </div>
      <button
        type="submit" :aria-label="sending ? 'Envoi en cours' : 'Envoyer le message'"
        :aria-busy="sending" :disabled="!connected || sending || preparing || locating || (!draft.trim() && !photo && !location)"
        class="grid size-10 shrink-0 place-items-center rounded-full bg-violet-700 text-white hover:bg-violet-800 disabled:bg-slate-200 disabled:text-slate-600"
      >
        <span v-if="sending" class="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true"></span>
        <PhPaperPlaneRight v-else class="size-5" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>
