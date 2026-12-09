<script setup lang="ts">
import { PhArrowsClockwise, PhFloppyDisk, PhPlus, PhTrash } from "@phosphor-icons/vue";
import { onMounted, onUnmounted, ref } from "vue";
import Button from "primevue/button";
import Card from "primevue/card";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import Toast from "primevue/toast";
import { useToast } from "primevue/usetoast";
import planningMascot from "./assets/Taupe-planning.png";
import { availabilityEndpoint, fullDayHours, isFullDay, weekdays, type AvailabilityRange, type AvailabilitySlot } from "./availability";
import AvailabilityCalendar from "./components/AvailabilityCalendar.vue";
import PageHeader from "./components/PageHeader.vue";
import { useSessionStore } from "./stores/session";

type SlotDraft = AvailabilityRange & { id?: number };

const sessionStore = useSessionStore();
const toast = useToast();
const request = new AbortController();
const slots = ref<AvailabilitySlot[]>();
const loadingError = ref("");
const saveError = ref("");
const saving = ref(false);
const dialogOpen = ref(false);
const draft = ref<SlotDraft>();
const allDay = ref(false);
const defaultHours = { startTime: "09:00", endTime: "10:00" };
const inputClass = "w-full rounded-md border border-slate-400 bg-white px-3 py-2";

async function send(path: string, method: string, body?: AvailabilityRange) {
  const response = await sessionStore.fetchAuthenticated(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: request.signal,
  });
  if (!response || response.status === 401) return;
  if (!response.ok) throw new Error();
  return response;
}

async function load() {
  loadingError.value = "";
  try {
    const response = await send(availabilityEndpoint, "GET");
    if (response) slots.value = await response.json();
  } catch {
    if (!request.signal.aborted) loadingError.value = "Impossible de charger tes disponibilités.";
  }
}

onMounted(load);
onUnmounted(() => request.abort());

function openCreate(range: AvailabilityRange = {
  dayOfWeek: 1,
  ...defaultHours,
}) {
  openEditor(range);
}

function openEdit(id: number) {
  const slot = slots.value?.find((item) => item.id === id);
  if (slot) openEditor(slot);
}

function openEditor(slot: SlotDraft) {
  saveError.value = "";
  allDay.value = isFullDay(slot);
  draft.value = allDay.value ? { ...slot, ...defaultHours } : { ...slot };
  dialogOpen.value = true;
}

function saveDraft() {
  const slot = draft.value;
  if (!slot) return;
  return saveSlot(allDay.value ? { ...slot, ...fullDayHours } : slot);
}

async function saveSlot(slot: SlotDraft) {
  if (saving.value || !slots.value) return;
  if (slot.endTime <= slot.startTime) {
    saveError.value = "L’heure de fin doit être après l’heure de début.";
    return;
  }
  saving.value = true;
  saveError.value = "";
  try {
    const { dayOfWeek, startTime, endTime } = slot;
    const response = await send(
      slot.id === undefined ? availabilityEndpoint : `${availabilityEndpoint}/${slot.id}`,
      slot.id === undefined ? "POST" : "PUT",
      { dayOfWeek, startTime, endTime },
    );
    if (!response) return;
    const saved: AvailabilitySlot = await response.json();
    slots.value = [...slots.value.filter(({ id }) => id !== saved.id), saved];
    dialogOpen.value = false;
    toast.add({ severity: "success", summary: "Disponibilité enregistrée.", life: 3500 });
  } catch {
    if (!request.signal.aborted) saveError.value = "Impossible d’enregistrer la disponibilité.";
  } finally {
    saving.value = false;
  }
}

function moveSlot(id: number, range: AvailabilityRange) {
  void saveSlot({ id, ...range });
}

async function removeSlot(id: number) {
  if (saving.value || !slots.value) return;
  saving.value = true;
  saveError.value = "";
  try {
    const response = await send(`${availabilityEndpoint}/${id}`, "DELETE");
    if (!response) return;
    slots.value = slots.value.filter((slot) => slot.id !== id);
    dialogOpen.value = false;
    toast.add({ severity: "success", summary: "Disponibilité supprimée.", life: 3500 });
  } catch {
    if (!request.signal.aborted) saveError.value = "Impossible de supprimer la disponibilité.";
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <main class="min-h-screen bg-violet-50 px-4 py-8 text-slate-900 sm:px-6 sm:py-12">
    <Toast :breakpoints="{ '480px': { width: 'calc(100vw - 2rem)', right: '1rem' } }" />
    <div class="mx-auto grid max-w-6xl gap-5">
      <PageHeader
        title="Mes disponibilités" description="Organise ta semaine et indique quand tu es disponible."
        :illustration="{ src: planningMascot, width: 1536, height: 1024 }"
      />
      <div v-if="slots" class="flex justify-end">
        <Button label="Ajouter un créneau" :disabled="saving" @click="openCreate()">
          <template #icon><PhPlus class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>

      <Card>
        <template #content>
          <div v-if="slots" class="grid gap-4">
            <p class="text-sm text-slate-600">
              Renseigne ta semaine type. Les créneaux s’appliquent chaque semaine.
              Glisse sur la grille pour créer un créneau.
            </p>
            <Message v-if="saveError && !dialogOpen" severity="error">{{ saveError }}</Message>
            <AvailabilityCalendar :slots="slots" :busy="saving || dialogOpen" @create="openCreate" @edit="openEdit" @change="moveSlot" />
            <p class="text-sm text-slate-600">Heure de Paris</p>
          </div>
          <div v-else-if="loadingError" class="grid justify-items-start gap-3">
            <Message severity="error">{{ loadingError }}</Message>
            <Button label="Réessayer" outlined @click="load">
              <template #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
          <p v-else role="status">Chargement des disponibilités…</p>
        </template>
      </Card>
    </div>

    <Dialog
      v-model:visible="dialogOpen"
      modal
      :header="draft?.id === undefined ? 'Ajouter un créneau' : 'Modifier le créneau'"
      :closable="!saving"
      :close-on-escape="!saving"
      class="w-[min(94vw,30rem)]"
    >
      <form v-if="draft" class="grid gap-4" @submit.prevent="saveDraft">
        <fieldset :disabled="saving" class="grid gap-4">
          <label class="grid gap-1">
            <span class="text-sm font-semibold">Jour de la semaine</span>
            <select v-model="draft.dayOfWeek" :class="inputClass" required>
              <option v-for="(day, index) in weekdays" :key="day" :value="index + 1">{{ day }}</option>
            </select>
          </label>
          <label class="flex items-center gap-2">
            <input v-model="allDay" type="checkbox" />
            Toute la journée
          </label>
          <div v-if="!allDay" class="grid grid-cols-2 gap-3">
            <label class="grid gap-1">
              <span class="text-sm font-semibold">Début</span>
              <input v-model="draft.startTime" type="time" :class="inputClass" required />
            </label>
            <label class="grid gap-1">
              <span class="text-sm font-semibold">Fin</span>
              <span v-if="draft.endTime === '24:00'" :class="inputClass">24:00</span>
              <input v-else v-model="draft.endTime" type="time" :class="inputClass" required />
            </label>
          </div>
          <label v-if="!allDay" class="flex items-center gap-2">
            <input v-model="draft.endTime" type="checkbox" true-value="24:00" false-value="" />
            Terminer à minuit
          </label>
        </fieldset>
        <Message v-if="saveError" severity="error">{{ saveError }}</Message>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <Button
            v-if="draft.id !== undefined"
            type="button"
            label="Supprimer"
            severity="danger"
            text
            :disabled="saving"
            @click="removeSlot(draft.id)"
          >
            <template #icon><PhTrash class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
          <Button type="submit" label="Enregistrer" :loading="saving">
            <template #icon><PhFloppyDisk class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
        </div>
      </form>
    </Dialog>
  </main>
</template>
