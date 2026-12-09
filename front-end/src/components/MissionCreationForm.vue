<script setup lang="ts">
import { PhPaperPlaneRight, PhPencilSimple, PhPlus, PhX } from "@phosphor-icons/vue";
import { onUnmounted, reactive, ref } from "vue";
import { Temporal } from "temporal-polyfill";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import { useSessionStore } from "../stores/session";

type MissionDraft = { title: string; description: string; location: string; datetime: string; price: string };
const props = defineProps<{ mission?: MissionDraft & { id: number } }>();
const emit = defineEmits<{ saved: [] }>();
const sessionStore = useSessionStore();
const visible = ref(false);
const saving = ref(false);
const error = ref("");
const emptyDraft = { title: "", description: "", location: "", datetime: "", price: "" };
const draft = reactive({ ...emptyDraft });
const request = new AbortController();
const input = "w-full rounded-md border border-slate-400 bg-white px-3 py-2";
let initialDateTime = "";

onUnmounted(() => request.abort());

function open() {
  const mission = props.mission;
  error.value = "";
  initialDateTime = mission ? Temporal.Instant.from(mission.datetime)
    .toZonedDateTimeISO("Europe/Paris").toPlainDateTime().toString({ smallestUnit: "minute" }) : "";
  Object.assign(draft, mission ? { ...mission, datetime: initialDateTime } : emptyDraft);
  visible.value = true;
}

async function submit() {
  if (saving.value) return;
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
  try {
    const response = await sessionStore.fetchAuthenticated(props.mission ? `api/mission/${props.mission.id}` : "api/mission", {
      method: props.mission ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, description, location, datetime, price: price.replace(",", ".") }),
      signal: request.signal,
    });
    if (!response || response.status === 401) return;
    if (!response.ok) throw new Error();

    Object.assign(draft, emptyDraft);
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
  <Button :label="mission ? 'Modifier' : 'Créer une mission'" :outlined="!!mission" @click="open">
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
      <Message v-if="error" severity="error">{{ error }}</Message>
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" label="Annuler" outlined :disabled="saving" @click="visible = false">
          <template #icon><PhX class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
        <Button type="submit" :label="mission ? 'Enregistrer' : 'Publier la mission'" :loading="saving">
          <template #icon><PhPaperPlaneRight class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>
    </form>
  </Dialog>
</template>
