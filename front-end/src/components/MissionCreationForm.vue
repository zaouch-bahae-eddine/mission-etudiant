<script setup lang="ts">
import { PhPaperPlaneRight, PhPencilSimple, PhPlus, PhX } from "@phosphor-icons/vue";
import { computed, onUnmounted, reactive, ref, useId, watch } from "vue";
import { Temporal } from "temporal-polyfill";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import Select from "primevue/select";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";
import { loadMissionCategories, missionCategories } from "../missionCategories";
import { useSessionStore } from "../stores/session";
import { MAX_MISSION_IMAGE_BYTES, MAX_MISSION_IMAGES, missionImageError, missionImageFormData, missionImageTypes, type MissionImage } from "../missionImages";

type MissionDraft = { title: string; description: string; location: string; datetime: string; price: string };
const props = defineProps<{ mission?: MissionDraft & { id: number; images?: MissionImage[]; categoryId?: number | null }; compact?: boolean }>();
const emit = defineEmits<{ saved: []; changed: [] }>();
const sessionStore = useSessionStore();
const visible = ref(false);
const saving = ref(false);
const loadingImages = ref(false);
const error = ref("");
const imageError = ref("");
const categoryId = ref<number | null>(null);
const categoryInputId = useId();
const categoriesError = ref("");
const loadingCategories = ref(false);
const savedImages = ref<MissionImage[]>([]);
const removedImages = ref<string[]>([]);
const selectedImages = ref<{ file: File; preview: string }[]>([]);
const imageCount = computed(() => savedImages.value.length - removedImages.value.length + selectedImages.value.length);
const emptyDraft = { title: "", description: "", location: "", datetime: "", price: "" };
const draft = reactive({ ...emptyDraft });
const request = new AbortController();
const input = "w-full rounded-md border border-slate-400 bg-white px-3 py-2";
let initialDateTime = "";
let partialSave = false;
let imageLoadVersion = 0;

function clearPreviews() {
  for (const { preview } of selectedImages.value) URL.revokeObjectURL(preview);
  selectedImages.value = [];
}

onUnmounted(() => {
  request.abort();
  clearPreviews();
});
watch(visible, (open) => {
  if (open) return;
  imageLoadVersion++;
  loadingImages.value = false;
  clearPreviews();
  if (partialSave) emit("changed");
  partialSave = false;
});

function open() {
  const mission = props.mission;
  error.value = "";
  imageError.value = "";
  categoryId.value = mission?.categoryId ?? null;
  savedImages.value = [...(mission?.images ?? [])];
  removedImages.value = [];
  clearPreviews();
  initialDateTime = mission ? Temporal.Instant.from(mission.datetime)
    .toZonedDateTimeISO("Europe/Paris").toPlainDateTime().toString({ smallestUnit: "minute" }) : "";
  Object.assign(draft, mission ? { ...mission, datetime: initialDateTime } : emptyDraft);
  visible.value = true;
  void refreshCategories();
  if (mission) void refreshSavedImages(mission.id);
}

async function refreshCategories() {
  categoriesError.value = "";
  loadingCategories.value = true;
  try {
    await loadMissionCategories();
  } catch {
    categoriesError.value = "Impossible de charger les catégories.";
  } finally {
    loadingCategories.value = false;
  }
}

async function refreshSavedImages(missionId: number) {
  const version = ++imageLoadVersion;
  loadingImages.value = true;
  try {
    const response = await sessionStore.fetchAuthenticated(`api/mission/${missionId}`, { signal: request.signal });
    if (!response?.ok) throw new Error();
    const data: { images?: MissionImage[] } = await response.json();
    if (version === imageLoadVersion && !request.signal.aborted) savedImages.value = data.images ?? [];
  } catch {
    if (version === imageLoadVersion && !request.signal.aborted) {
      imageError.value = "Impossible d’actualiser les images enregistrées.";
    }
  } finally {
    if (version === imageLoadVersion) loadingImages.value = false;
  }
}

function selectImages(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  imageError.value = "";
  if (files.some((file) => !missionImageTypes.includes(file.type))) {
    imageError.value = "Choisis des images JPEG, PNG ou WEBP.";
    return;
  }
  if (files.some((file) => file.size === 0 || file.size > MAX_MISSION_IMAGE_BYTES)) {
    imageError.value = "Chaque image doit être non vide et peser au maximum 5 Mo.";
    return;
  }
  if (files.length + imageCount.value > MAX_MISSION_IMAGES) {
    imageError.value = "Tu peux ajouter au maximum 3 images par mission.";
    return;
  }
  selectedImages.value.push(...files.map((file) => ({ file, preview: URL.createObjectURL(file) })));
}

function removeSelectedImage(index: number) {
  const [image] = selectedImages.value.splice(index, 1);
  if (image) URL.revokeObjectURL(image.preview);
  imageError.value = "";
}

function toggleSavedImage(id: string) {
  if (removedImages.value.includes(id)) {
    if (imageCount.value >= MAX_MISSION_IMAGES) {
      imageError.value = "Retire une autre image avant de conserver celle-ci.";
      return;
    }
    removedImages.value = removedImages.value.filter((imageId) => imageId !== id);
  } else {
    removedImages.value.push(id);
  }
  imageError.value = "";
}

async function saveImages(missionId: number) {
  const path = `api/missions/${missionId}/images`;
  for (const id of removedImages.value) {
    const response = await sessionStore.fetchAuthenticated(`${path}/${id}`, { method: "DELETE", signal: request.signal });
    if (!response?.ok) {
      imageError.value = missionImageError(response?.status ?? 0);
      return false;
    }
    savedImages.value = savedImages.value.filter((image) => image.id !== id);
    removedImages.value = removedImages.value.filter((imageId) => imageId !== id);
  }
  if (!selectedImages.value.length) return true;
  const response = await sessionStore.fetchAuthenticated(path, {
    method: "POST",
    body: missionImageFormData(selectedImages.value.map(({ file }) => file)),
    signal: request.signal,
  });
  if (!response?.ok) {
    imageError.value = missionImageError(response?.status ?? 0);
    return false;
  }
  return true;
}

async function submit() {
  if (saving.value || loadingImages.value) return;
  const selectedCategory = categoryId.value;
  if (!selectedCategory || !missionCategories.value?.some(({ id }) => id === selectedCategory)) {
    error.value = "Choisis une catégorie pour la mission.";
    return;
  }
  const { title, description, location, price } = draft;
  if (!title || !description || !location || !/^\d{1,8}(?:[.,]\d{1,2})?$/.test(price)) {
    error.value = "Renseigne tous les champs et indique un montant avec deux décimales au maximum.";
    return;
  }

  let datetime: string;
  try {
    datetime = props.mission && draft.datetime === initialDateTime
      ? props.mission.datetime : Temporal.PlainDateTime.from(draft.datetime)
      .toZonedDateTime("Europe/Paris", { disambiguation: "reject" })
      .toInstant()
      .toString();
  } catch {
    error.value = "Choisis une date et une heure valides en heure de Paris.";
    return;
  }

  saving.value = true;
  error.value = "";
  imageError.value = "";
  const mission = props.mission;
  const fields = { title, description, location, datetime, price: price.replace(",", ".") };
  const files = selectedImages.value.map(({ file }) => file);
  try {
    const multipart = !mission && files.length > 0;
    const response = await sessionStore.fetchAuthenticated(mission ? `api/mission/${mission.id}` : "api/missions", {
      method: mission ? "PUT" : "POST",
      headers: multipart ? undefined : { "Content-Type": "application/json" },
      body: multipart
        ? missionImageFormData(files, { ...fields, categoryId: String(selectedCategory) })
        : JSON.stringify({ ...fields, categoryId: selectedCategory }),
      signal: request.signal,
    });
    if (!response || response.status === 401) return;
    if (!response.ok) {
      if (response.status === 400 && (await response.clone().json().catch(() => null))?.message === "Catégorie de mission inconnue.") {
        error.value = "Cette catégorie n’est plus disponible.";
        return;
      }
      if (multipart) {
        imageError.value = missionImageError(response.status);
        return;
      }
      throw new Error();
    }
    if (mission) {
      partialSave = true;
      try {
        if (!await saveImages(mission.id)) return;
      } catch {
        if (!request.signal.aborted) imageError.value = "Impossible d’enregistrer les images. Réessaie.";
        return;
      }
    }

    Object.assign(draft, emptyDraft);
    partialSave = false;
    visible.value = false;
    emit("saved");
  } catch {
    if (!request.signal.aborted) error.value = "Impossible d’enregistrer la mission. Réessaie.";
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Button
    :label="compact ? undefined : mission ? 'Modifier' : 'Créer une mission'"
    :aria-label="compact ? 'Modifier la mission' : undefined" :title="compact ? 'Modifier la mission' : undefined"
    :class="{ 'size-8! rounded-xl! border-violet-100! p-0! text-violet-800! hover:bg-violet-50!': compact }"
    :outlined="!!mission" @click="open"
  >
    <template #icon><PhPencilSimple v-if="mission" class="size-4 shrink-0" aria-hidden="true" /><PhPlus v-else class="size-4 shrink-0" aria-hidden="true" /></template>
  </Button>
  <Dialog
    v-model:visible="visible"
    modal
    :header="mission ? 'Modifier la mission' : 'Créer une mission'"
    class="w-[min(94vw,34rem)]"
    :closable="!saving"
    :close-on-escape="!saving"
  >
    <form class="grid gap-4" @submit.prevent="submit">
      <fieldset :disabled="saving" class="grid gap-4 sm:grid-cols-2">
        <label class="grid gap-1 sm:col-span-2">
          <span class="text-sm font-semibold">Titre</span>
          <input v-model.trim="draft.title" name="title" :class="input" maxlength="255" required />
        </label>
        <div class="grid gap-1 sm:col-span-2">
          <label :for="categoryInputId" class="text-sm font-semibold">Catégorie</label>
          <Select
            v-model="categoryId" :input-id="categoryInputId" :options="missionCategories ?? []"
            option-label="name" option-value="id" placeholder="Choisis une catégorie"
            filter filter-placeholder="Rechercher une catégorie" filter-locale="fr-FR"
            empty-filter-message="Aucune catégorie trouvée."
            :loading="loadingCategories" :disabled="saving || !!categoriesError"
          >
            <template #option="{ option }"><MissionCategoryLabel :category="option" /></template>
            <template #value="{ value, placeholder }">
              <MissionCategoryLabel v-if="value" :category-id="value" />
              <span v-else>{{ placeholder }}</span>
            </template>
          </Select>
          <Message v-if="categoriesError" severity="error">
            {{ categoriesError }}
            <Button type="button" label="Réessayer" size="small" text @click="refreshCategories" />
          </Message>
        </div>
        <label class="grid gap-1 sm:col-span-2">
          <span class="text-sm font-semibold">Description</span>
          <textarea v-model.trim="draft.description" name="description" rows="4" :class="input" required />
        </label>
        <label class="grid gap-1 sm:col-span-2">
          <span class="text-sm font-semibold">Lieu</span>
          <input v-model.trim="draft.location" name="location" :class="input" maxlength="255" required />
        </label>
        <label class="grid gap-1">
          <span class="text-sm font-semibold">Date et heure (heure de Paris)</span>
          <input v-model="draft.datetime" name="datetime" type="datetime-local" :class="input" required />
        </label>
        <label class="grid gap-1">
          <span class="text-sm font-semibold">Rémunération (€)</span>
          <input v-model.trim="draft.price" name="price" inputmode="decimal" :class="input" maxlength="11" required />
        </label>
      </fieldset>
      <fieldset :disabled="saving || loadingImages" class="grid gap-3">
        <legend class="mb-1 text-sm font-semibold">Images ({{ imageCount }}/{{ MAX_MISSION_IMAGES }})</legend>
        <p v-if="loadingImages" role="status" class="text-sm text-slate-600">Actualisation des images…</p>
        <label class="grid gap-1 text-sm">
          <span>JPEG, PNG ou WEBP, 5 Mo par image</span>
          <input type="file" multiple :accept="missionImageTypes.join(',')" :disabled="imageCount >= MAX_MISSION_IMAGES" :class="input" @change="selectImages" />
        </label>
        <ul v-if="savedImages.length || selectedImages.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <li v-for="image in savedImages" :key="image.id" class="grid gap-1">
            <img :src="image.url" alt="Image enregistrée" class="aspect-square w-full rounded-md object-cover" :class="{ 'opacity-40': removedImages.includes(image.id) }" />
            <Button
              type="button" size="small" text :disabled="saving"
              :label="removedImages.includes(image.id) ? 'Conserver' : 'Retirer'"
              @click="toggleSavedImage(image.id)"
            />
          </li>
          <li v-for="({ file, preview }, index) in selectedImages" :key="preview" class="grid gap-1">
            <img :src="preview" :alt="file.name" class="aspect-square w-full rounded-md object-cover" />
            <Button type="button" size="small" text label="Retirer" :disabled="saving" @click="removeSelectedImage(index)" />
          </li>
        </ul>
      </fieldset>
      <Message v-if="imageError" severity="error">{{ imageError }}</Message>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" label="Annuler" outlined :disabled="saving" @click="visible = false">
          <template #icon><PhX class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
        <Button type="submit" :label="mission ? 'Enregistrer' : 'Publier la mission'" :loading="saving" :disabled="loadingImages || loadingCategories || !!categoriesError">
          <template #icon><PhPaperPlaneRight class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>
    </form>
  </Dialog>
</template>
