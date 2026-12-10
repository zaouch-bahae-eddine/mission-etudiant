<script setup lang="ts">
import { PhArrowCounterClockwise, PhArrowsClockwise, PhCheck, PhUsersThree, PhX } from "@phosphor-icons/vue";
import { onUnmounted, ref, useId } from "vue";
import { useRouter } from "vue-router";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import { useToast } from "primevue/usetoast";
import type { ApplicationStatus } from "../missionApplications";
import { Routes } from "../router";
import { useSessionStore } from "../stores/session";
import PublicStudentAvatar from "./PublicStudentAvatar.vue";
import ReviewForm from "./ReviewForm.vue";

type Candidate = {
  id: string;
  userId: string;
  hasPublicProfile: boolean;
  candidateName: string | null;
  candidateAvatarUrl: string | null;
  createdAt: string;
  status: ApplicationStatus;
};
type Decision = "ACCEPTED" | "REJECTED" | "PENDING";
const confirmations: Record<Decision, string> = {
  ACCEPTED: "Candidature acceptée.",
  REJECTED: "Candidature refusée.",
  PENDING: "Décision annulée.",
};

function hasDecision(status: ApplicationStatus) {
  return status === "ACCEPTED" || status === "REJECTED";
}

const props = defineProps<{ missionId: number; reviewedUserIds: number[] }>();
const emit = defineEmits<{ reviewClosed: []; decisionChanged: [] }>();
const sessionStore = useSessionStore();
const router = useRouter();
const toast = useToast();
const listId = useId();
const expanded = ref(false);
const candidates = ref<Candidate[]>();
const error = ref("");
const decisionError = ref("");
const deciding = ref<{ id: string; status: Decision }>();
const selectedCandidate = ref<Candidate>();
const candidateOpen = ref(false);
const request = new AbortController();
let loading = false;
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });

onUnmounted(() => request.abort());

async function load() {
  if (loading || deciding.value) return;
  loading = true;
  candidates.value = undefined;
  error.value = "";
  try {
    const response = await sessionStore.fetchAuthenticated(`api/mission/${props.missionId}/applications`, {
      signal: request.signal,
    });
    if (!response || response.status === 401) return;
    if (!response.ok) throw new Error();
    candidates.value = await response.json();
  } catch {
    if (!request.signal.aborted) error.value = "Impossible de charger les candidatures.";
  } finally {
    loading = false;
  }
}

function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value) void load();
}

function openCandidate(candidate: Candidate) {
  selectedCandidate.value = candidate;
  candidateOpen.value = true;
}

async function decide(candidate: Candidate, status: Decision) {
  const canDecide = status === "PENDING" ? hasDecision(candidate.status) : candidate.status === "PENDING";
  if (loading || deciding.value || !canDecide) return;
  deciding.value = { id: candidate.id, status };
  decisionError.value = "";
  let reload = false;
  try {
    const response = await sessionStore.fetchAuthenticated(
      `api/mission/${props.missionId}/applications/${candidate.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
        signal: request.signal,
      },
    );
    if (!response || response.status === 401) return;
    if (response.status === 409) {
      decisionError.value = "Cette candidature a changé. La liste a été actualisée.";
      reload = true;
      return;
    }
    if (!response.ok) throw new Error();
    const updated: { status: ApplicationStatus } = await response.json();
    candidate.status = updated.status;
    emit("decisionChanged");
    toast.add({
      severity: "success",
      summary: confirmations[status],
      life: 3500,
    });
  } catch {
    if (!request.signal.aborted) decisionError.value = "Impossible d’enregistrer la décision. Réessaie.";
  } finally {
    deciding.value = undefined;
    if (reload) void load();
  }
}
</script>

<template>
  <div class="grid gap-3 border-t border-slate-200 pt-3">
    <Button
      :label="expanded ? 'Masquer les candidatures' : 'Voir les candidatures'"
      size="small"
      outlined
      class="justify-self-start"
      :aria-expanded="expanded"
      :aria-controls="listId"
      @click="toggle"
    >
      <template #icon><PhUsersThree class="size-4 shrink-0" aria-hidden="true" /></template>
    </Button>
    <div v-show="expanded" :id="listId" class="grid gap-2">
      <Message v-if="decisionError" severity="warn">{{ decisionError }}</Message>
      <template v-if="error">
        <Message severity="error">{{ error }}</Message>
        <Button label="Réessayer" size="small" text class="justify-self-start" @click="load">
          <template #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </template>
      <p v-else-if="!candidates" role="status" class="text-sm text-slate-600">Chargement des candidatures…</p>
      <p v-else-if="!candidates.length" class="text-sm text-slate-600">Aucune candidature reçue.</p>
      <ul v-else class="grid divide-y divide-slate-200">
        <li v-for="candidate in candidates" :key="candidate.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
          <component
            :is="candidate.hasPublicProfile ? 'a' : 'button'"
            v-bind="candidate.hasPublicProfile ? {
              href: router.resolve({ name: Routes.PUBLIC_STUDENT.name, params: { id: candidate.userId } }).href,
            } : { type: 'button', 'aria-haspopup': 'dialog' }"
            class="flex min-w-0 cursor-pointer items-center gap-3 rounded-md text-left text-violet-800 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2"
            @click="!candidate.hasPublicProfile && openCandidate(candidate)"
          >
            <PublicStudentAvatar
              class="size-10 text-sm"
              :name="candidate.candidateName ?? ''"
              :url="candidate.candidateAvatarUrl"
            />
            <span class="grid min-w-0">
              <span class="wrap-anywhere text-sm font-semibold">{{ candidate.candidateName || "Nom indisponible" }}</span>
              <span class="text-sm text-slate-600">Le {{ dateFormat.format(new Date(candidate.createdAt)) }}</span>
              <span class="text-sm">
                Voir le profil
              </span>
            </span>
          </component>
          <div class="grid justify-items-end gap-2">
            <ReviewForm
              v-if="candidate.status === 'ACCEPTED' && reviewedUserIds.includes(Number(candidate.userId))"
              :mission-id="missionId" :reviewed-user-id="Number(candidate.userId)"
              :recipient-name="candidate.candidateName" @saved="emit('reviewClosed')" @unavailable="emit('reviewClosed')"
            />
            <div v-if="candidate.status === 'PENDING'" class="flex flex-wrap gap-2">
              <Button
                label="Accepter" size="small" severity="success"
                :disabled="!!deciding"
                :loading="deciding?.id === candidate.id && deciding.status === 'ACCEPTED'"
                @click="decide(candidate, 'ACCEPTED')"
              >
                <template #icon><PhCheck class="size-4 shrink-0" aria-hidden="true" /></template>
              </Button>
              <Button
                label="Refuser" size="small" severity="danger" outlined
                :disabled="!!deciding"
                :loading="deciding?.id === candidate.id && deciding.status === 'REJECTED'"
                @click="decide(candidate, 'REJECTED')"
              >
                <template #icon><PhX class="size-4 shrink-0" aria-hidden="true" /></template>
              </Button>
            </div>
            <Button
              v-else-if="hasDecision(candidate.status)"
              label="Annuler ma décision" size="small" outlined
              :disabled="!!deciding"
              :loading="deciding?.id === candidate.id && deciding.status === 'PENDING'"
              @click="decide(candidate, 'PENDING')"
            >
              <template #icon><PhArrowCounterClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
        </li>
      </ul>
    </div>
    <Dialog v-model:visible="candidateOpen" header="Profil du candidat" modal class="w-[min(94vw,28rem)]">
      <div v-if="selectedCandidate" class="grid gap-3">
        <div class="flex items-center gap-3">
          <PublicStudentAvatar
            class="size-14"
            :name="selectedCandidate.candidateName ?? ''"
            :url="selectedCandidate.candidateAvatarUrl"
          />
          <div class="min-w-0">
            <p class="wrap-anywhere font-semibold">{{ selectedCandidate.candidateName || "Nom indisponible" }}</p>
            <p class="text-sm text-slate-600">Candidature envoyée le {{ dateFormat.format(new Date(selectedCandidate.createdAt)) }}</p>
          </div>
        </div>
        <p class="text-sm text-slate-600">Ce candidat n’a pas encore de fiche étudiante publique.</p>
      </div>
    </Dialog>
  </div>
</template>
