<script setup lang="ts">
import { PhArrowCounterClockwise, PhArrowsClockwise, PhCheck, PhUsersThree, PhX } from "@phosphor-icons/vue";
import { onUnmounted, ref, useId } from "vue";
import { useRouter } from "vue-router";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import { useToast } from "primevue/usetoast";
import type { ApplicationPage, ApplicationStatus } from "../missionApplications";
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
const nextCursor = ref<string | null>(null);
const error = ref("");
const decisionError = ref("");
const deciding = ref<{ id: string; status: Decision }>();
const selectedCandidate = ref<Candidate>();
const candidateOpen = ref(false);
const request = new AbortController();
const loading = ref(false);
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });

onUnmounted(() => request.abort());

async function load(cursor?: string) {
  if (loading.value || deciding.value) return;
  loading.value = true;
  if (!cursor) {
    candidates.value = undefined;
    nextCursor.value = null;
  }
  error.value = "";
  const path = `api/mission/${props.missionId}/applications`;
  const params = new URLSearchParams(cursor ? { cursor } : {});
  try {
    const response = await sessionStore.fetchAuthenticated(cursor ? `${path}?${params}` : path, {
      signal: request.signal,
    });
    if (!response || response.status === 401) return;
    if (!response.ok) throw new Error();
    const result: ApplicationPage<Candidate> = await response.json();
    if (request.signal.aborted) return;
    const existing = candidates.value ?? [];
    const ids = new Set(existing.map(({ id }) => id));
    candidates.value = [...existing, ...result.applications.filter(({ id }) => !ids.has(id))];
    nextCursor.value = result.nextCursor;
  } catch {
    if (!request.signal.aborted) error.value = cursor
      ? "Impossible de charger les candidatures suivantes."
      : "Impossible de charger les candidatures.";
  } finally {
    loading.value = false;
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
  if (loading.value || deciding.value || !canDecide) return;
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
      <p v-if="!candidates && !error" role="status" class="text-sm text-slate-600">Chargement des candidatures…</p>
      <p v-else-if="candidates && !candidates.length" class="text-sm text-slate-600">Aucune candidature reçue.</p>
      <ul v-else-if="candidates" class="grid divide-y divide-slate-200">
        <li v-for="candidate in candidates" :key="candidate.id" class="flex flex-wrap items-center justify-between gap-2 py-1">
          <component
            :is="candidate.hasPublicProfile ? 'a' : 'button'"
            v-bind="candidate.hasPublicProfile ? {
              href: router.resolve({ name: Routes.PUBLIC_STUDENT.name, params: { id: candidate.userId } }).href,
            } : { type: 'button', 'aria-haspopup': 'dialog' }"
            class="flex min-w-0 p-2 cursor-pointer items-center gap-3 rounded-md text-left text-violet-800 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2"
            @click="!candidate.hasPublicProfile && openCandidate(candidate)"
          >
            <PublicStudentAvatar
              class="size-10 text-sm"
              :name="candidate.candidateName ?? ''"
              :url="candidate.candidateAvatarUrl"
            />
            <span class="grid min-w-0">
              <span class="wrap-anywhere text-sm font-semibold">{{ candidate.candidateName || "Nom indisponible" }}</span>
              <span class="text-sm text-slate-600 text-[8pt]">Le {{ dateFormat.format(new Date(candidate.createdAt)) }}</span>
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
                :disabled="loading || !!deciding"
                :loading="deciding?.id === candidate.id && deciding.status === 'ACCEPTED'"
                @click="decide(candidate, 'ACCEPTED')"
              >
                <template #icon><PhCheck class="size-4 shrink-0" aria-hidden="true" /></template>
              </Button>
              <Button
                label="Refuser" size="small" severity="danger" outlined
                :disabled="loading || !!deciding"
                :loading="deciding?.id === candidate.id && deciding.status === 'REJECTED'"
                @click="decide(candidate, 'REJECTED')"
              >
                <template #icon><PhX class="size-4 shrink-0" aria-hidden="true" /></template>
              </Button>
            </div>
            <Button
              v-else-if="hasDecision(candidate.status)"
              label="Annuler ma décision" size="small" outlined
              :disabled="loading || !!deciding"
              :loading="deciding?.id === candidate.id && deciding.status === 'PENDING'"
              @click="decide(candidate, 'PENDING')"
            >
              <template #icon><PhArrowCounterClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
        </li>
      </ul>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <Button
        v-if="nextCursor || error" type="button" size="small" text class="justify-self-start"
        :label="error ? 'Réessayer' : 'Charger plus de candidatures'"
        :loading="loading" :disabled="!!deciding" @click="load(nextCursor ?? undefined)"
      >
        <template v-if="error" #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
      </Button>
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
