<script setup lang="ts">
import { onUnmounted, ref, useId } from "vue";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import Textarea from "primevue/textarea";
import { useToast } from "primevue/usetoast";
import { submitReview, type ReviewTarget } from "../reviews";

const props = defineProps<ReviewTarget & { recipientName: string | null }>();
const emit = defineEmits<{ saved: []; unavailable: [] }>();
const toast = useToast();
const id = useId();
const visible = ref(false);
const saving = ref(false);
const rating = ref<number>();
const comment = ref("");
const error = ref("");
const request = new AbortController();
onUnmounted(() => request.abort());

function open() {
  rating.value = undefined;
  comment.value = "";
  error.value = "";
  visible.value = true;
}

async function save() {
  if (rating.value === undefined || saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    const response = await submitReview(props.missionId, {
      reviewedUserId: props.reviewedUserId,
      rating: rating.value,
      comment: comment.value.trim() || null,
    }, request.signal);
    if (request.signal.aborted) return;
    if (response?.ok) {
      visible.value = false;
      toast.add({ severity: "success", summary: "Avis envoyé. Il sera publié dans trois jours.", life: 4500 });
      emit("saved");
    } else if (response && [403, 404, 409].includes(response.status)) {
      visible.value = false;
      toast.add({ severity: "warn", summary: "Tu ne peux plus laisser d’avis pour cette mission.", life: 4500 });
      emit("unavailable");
    } else {
      error.value = response?.status === 401 || !response
        ? "Reconnecte-toi pour envoyer ton avis."
        : "Impossible d’envoyer ton avis. Réessaie.";
    }
  } catch {
    if (!request.signal.aborted) error.value = "Impossible d’envoyer ton avis. Réessaie.";
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Button label="Laisser un avis" size="small" outlined @click="open" />
  <Dialog
    v-model:visible="visible" header="Laisser un avis" modal
    :closable="!saving" :close-on-escape="!saving" class="w-[min(94vw,28rem)]"
  >
    <form class="grid gap-4" @submit.prevent="save">
      <p v-if="recipientName" class="font-semibold">{{ recipientName }}</p>
      <fieldset :disabled="saving" class="grid gap-2">
        <legend class="mb-1 text-sm font-semibold">Note sur 5</legend>
        <div class="flex flex-wrap gap-2">
          <label v-for="score in 5" :key="score" class="cursor-pointer">
            <input v-model="rating" :name="`${id}-rating`" type="radio" :value="score" required class="peer sr-only" />
            <span class="grid size-10 place-items-center rounded-lg border border-violet-200 font-semibold text-violet-900 peer-checked:bg-violet-700 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">{{ score }}</span>
          </label>
        </div>
      </fieldset>
      <label class="grid gap-1 text-sm font-semibold">
        Commentaire (facultatif)
        <Textarea v-model="comment" rows="4" maxlength="2000" :disabled="saving" class="w-full" />
      </label>
      <p class="text-sm text-slate-600">Ton avis sera publié dans trois jours.</p>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" label="Annuler" outlined :disabled="saving" @click="visible = false" />
        <Button type="submit" label="Envoyer l’avis" :disabled="rating === undefined" :loading="saving" />
      </div>
    </form>
  </Dialog>
</template>
