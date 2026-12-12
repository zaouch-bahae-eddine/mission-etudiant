<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { PhArrowClockwise, PhCheck, PhFilePdf, PhIdentificationCard, PhMinus, PhPlus, PhX } from "@phosphor-icons/vue";
import { ApiError, labels, request, type Decision, type Verification } from "./api";

const props = defineProps<{ item: Verification }>();
const emit = defineEmits<{ done: [message: string]; expired: [error: ApiError]; busy: [saving: boolean] }>();
const selected = ref(0);
const file = computed(() => props.item.documents[selected.value]);
const url = ref("");
const zoom = ref(100);
const rotation = ref(0);
const retry = ref(0);
const error = ref("");
const decisionError = ref("");
const dialog = ref<HTMLDialogElement>();
const choice = ref<Decision>("VERIFIED");
const reason = ref("");
const saving = ref(false);
const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });

function handle(e: unknown) {
  if (e instanceof ApiError && [401, 403].includes(e.status)) emit("expired", e);
  return e instanceof ApiError ? e.message : "Connexion interrompue. Actualisez le dossier.";
}

watch([file, retry], async ([doc], _, onCleanup) => {
  url.value = error.value = "";
  rotation.value = 0;
  zoom.value = 100;
  if (!doc) return;
  const controller = new AbortController();
  let src = "";
  onCleanup(() => {
    controller.abort();
    if (src) URL.revokeObjectURL(src);
  });
  try {
    const response = await request(`/${props.item.id}/documents/${doc.id}`, { signal: controller.signal });
    const blob = await response.blob();
    if (controller.signal.aborted) return;
    if (!["image/png", "image/jpeg", "application/pdf"].includes(blob.type)) throw new Error();
    src = URL.createObjectURL(blob);
    url.value = src;
  } catch (e) {
    if (!controller.signal.aborted) error.value = handle(e);
  }
}, { immediate: true });

function confirm(status: Decision) {
  choice.value = status;
  reason.value = decisionError.value = "";
  dialog.value?.showModal();
}
async function submit() {
  if (saving.value) return;
  saving.value = true;
  emit("busy", true);
  decisionError.value = "";
  const status = choice.value;
  try {
    await request("/" + props.item.id, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(status === "VERIFIED" ? { status } : { status, reason: reason.value.trim() }),
    });
    dialog.value?.close();
    emit("done", `Demande n° ${props.item.id} ${status === "VERIFIED" ? "validée" : "refusée"}. Notification enregistrée.`);
  } catch (e) { decisionError.value = handle(e); }
  finally { saving.value = false; emit("busy", false); }
}
onBeforeUnmount(() => dialog.value?.close());
</script>

<template>
  <article>
    <div class="line subject">
      <div>
        <div class="eyebrow">Dossier n° {{ item.id }}</div>
        <h2>{{ item.firstName }} {{ item.lastName }}</h2>
        <p>{{ item.email }}</p>
      </div>
      <span class="pill" :class="item.status">{{ labels[item.status] }}</span>
    </div>
    <p class="dates">Déposé le {{ date.format(new Date(item.createdAt)) }}
      <template v-if="item.processedAt && ['VERIFIED','REJECTED'].includes(item.status)"> · Décision du {{ date.format(new Date(item.processedAt)) }}</template>
    </p>
    <p v-if="item.reason" class="reason"><strong>{{ item.status === "REJECTED" ? "Motif interne" : "Contrôle automatique" }}</strong> · {{ item.reason }}</p>

    <template v-if="item.actionable && file">
      <div class="tabs">
        <button v-for="(doc, index) in item.documents" :key="doc.id" :aria-pressed="index === selected" @click="selected = index">
          <PhFilePdf v-if="doc.extension === 'pdf'" /><PhIdentificationCard v-else />
          {{ doc.type === "SCHOOL_CERTIFICATE" ? "Certificat de scolarité" : index === 0 ? "Identité · recto" : "Identité · verso" }}
        </button>
      </div>
      <div class="viewer">
        <p v-if="error" role="alert">{{ error }} <button class="outline" @click="retry++">Réessayer</button></p>
        <p v-else-if="!url" role="status">Chargement du justificatif…</p>
        <iframe v-else-if="file.extension === 'pdf'" :src="url" title="Certificat de scolarité" />
        <template v-else>
          <div class="canvas">
            <img :src="url" :alt="'Justificatif ' + (selected + 1)" :style="{ width: zoom + '%', transform: 'rotate(' + rotation + 'deg)' }"
              @error="error = 'Image illisible.'" />
          </div>
          <div class="controls">
            <button aria-label="Réduire" :disabled="zoom <= 50" @click="zoom -= 25"><PhMinus /></button>
            <span>{{ zoom }} %</span>
            <button aria-label="Agrandir" :disabled="zoom >= 250" @click="zoom += 25"><PhPlus /></button>
            <button aria-label="Pivoter" @click="rotation += 90"><PhArrowClockwise /></button>
          </div>
        </template>
      </div>
    </template>
    <p v-else class="center">{{ item.actionable ? "Aucune pièce disponible pour ce dossier." : "Consultation seule. Les justificatifs sont réservés aux dossiers à examiner." }}</p>
    <div v-if="item.actionable" class="actions">
      <button class="danger" @click="confirm('REJECTED')"><PhX /> Refuser</button>
      <button class="primary" :disabled="!url || !!error" @click="confirm('VERIFIED')"><PhCheck /> Valider le compte</button>
    </div>
    <dialog ref="dialog" aria-labelledby="confirmation" @cancel="saving && $event.preventDefault()">
      <form @submit.prevent="submit">
        <h2 id="confirmation">{{ choice === "VERIFIED" ? "Valider le compte" : "Refuser la demande" }} de {{ item.firstName }} {{ item.lastName }} ?</h2>
        <p>La décision sera définitive pour ce dossier. L’étudiant recevra une notification et les justificatifs seront supprimés.</p>
        <label v-if="choice === 'REJECTED'">Motif interne du refus
          <textarea v-model="reason" required maxlength="100" rows="3" placeholder="Indiquez le motif sans données sensibles"></textarea>
          <small>Ce motif ne sera pas envoyé à l’étudiant.</small>
        </label>
        <p v-if="decisionError" role="alert">{{ decisionError }}</p>
        <div class="actions">
          <button type="button" class="outline" :disabled="saving" @click="dialog?.close()">Annuler</button>
          <button :class="choice === 'VERIFIED' ? 'primary' : 'danger'" :disabled="saving || (choice === 'REJECTED' && !reason.trim())">
            {{ saving ? "Enregistrement…" : choice === "VERIFIED" ? "Confirmer la validation" : "Confirmer le refus" }}
          </button>
        </div>
      </form>
    </dialog>
  </article>
</template>
