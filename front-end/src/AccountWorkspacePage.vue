<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import Badge from "primevue/badge";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import Toast from "primevue/toast";
import { useToast } from "primevue/usetoast";
import MissionAuthor from "./components/MissionAuthor.vue";
import MissionCandidates from "./components/MissionCandidates.vue";
import MissionCreationForm from "./components/MissionCreationForm.vue";
import RoutePaginator from "./components/RoutePaginator.vue";
import { applicationStatuses as statuses, type ApplicationStatus } from "./missionApplications";
import { useSessionStore } from "./stores/session";

type Mission = {
  id: number;
  title: string;
  description: string;
  location: string;
  datetime: string;
  price: string;
  authorName: string | null;
  authorId: number;
  authorAvatarUrl: string | null;
  authorHasPublicProfile: boolean;
  ownMission?: boolean;
  applicationStatus?: ApplicationStatus | null;
};
type Application = { id: string; missionId: string; missionTitle: string | null; createdAt: string; status: ApplicationStatus };
type MissionPage = { missions: Mission[]; totalRecords: number; pageSize: number };
type Workspace = "feed" | "myMissions" | "applications" | "messages";

const props = defineProps<{ workspace: Workspace }>();
const sections = {
  feed: { title: "Fil des missions", empty: "Aucune mission à afficher." },
  myMissions: { title: "Mes missions créées", empty: "Tu n’as encore créé aucune mission." },
  applications: { title: "Mes candidatures", empty: "Tu n’as encore envoyé aucune candidature." },
  messages: { title: "Messagerie", empty: "La messagerie n’est pas encore disponible." },
};
const sessionStore = useSessionStore();
const toast = useToast();
const route = useRoute();
const router = useRouter();
const page = computed(() => {
  if (props.workspace !== "feed" && props.workspace !== "myMissions") return 1;
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 && value <= 1_000_000 ? value : 1;
});
const missionPage = ref<MissionPage>();
const applications = ref<Application[]>();
const error = ref("");
const deleteTarget = ref<Mission>();
const deleteOpen = ref(false);
const deleting = ref(false);
const deleteError = ref("");
const listVersion = ref(0);
const applying = reactive(new Set<number>());
const alreadyApplied = reactive(new Set<number>());
const applicationErrors = reactive(new Map<number, string>());
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const missionDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });

watch([() => props.workspace, page, listVersion], async ([workspace, currentPage], _, onCleanup) => {
  missionPage.value = undefined;
  applications.value = undefined;
  error.value = "";
  if (workspace === "messages") return;

  const request = new AbortController();
  onCleanup(() => request.abort());
  const apiPath = workspace === "applications"
    ? "api/mission-applications/me"
    : `api/mission/${workspace === "feed" ? "feed" : "me"}?page=${currentPage}`;

  try {
    const response = await sessionStore.fetchAuthenticated(apiPath, { signal: request.signal });
    if (!response || response.status === 401) return;
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (request.signal.aborted) return;
    if (workspace === "applications") applications.value = data;
    else missionPage.value = data;
  } catch {
    if (!request.signal.aborted) error.value = "Impossible de charger cette page.";
  }
}, { immediate: true });

function missionCreated() {
  toast.add({ severity: "success", summary: "Mission publiée.", life: 3500 });
  if (page.value === 1) listVersion.value += 1;
  else void router.replace({ query: { ...route.query, page: undefined } });
}

function missionUpdated() {
  toast.add({ severity: "success", summary: "Mission modifiée.", life: 3500 });
  listVersion.value += 1;
}

function confirmDelete(mission: Mission) {
  deleteError.value = "";
  deleteTarget.value = mission;
  deleteOpen.value = true;
}

async function deleteMission() {
  if (!deleteTarget.value || deleting.value) return;
  deleting.value = true;
  deleteError.value = "";
  try {
    const response = await sessionStore.fetchAuthenticated(`api/mission/${deleteTarget.value.id}`, { method: "DELETE" });
    if (!response || response.status === 401) return;
    if (!response.ok && response.status !== 404) throw new Error();
    deleteOpen.value = false;
    listVersion.value += 1;
    toast.add({
      severity: "success",
      summary: response.status === 404 ? "Cette mission n’est plus disponible." : "Mission supprimée.",
      life: 3500,
    });
  } catch {
    deleteError.value = "Impossible de supprimer la mission. Réessaie.";
  } finally {
    deleting.value = false;
  }
}

async function apply(mission: Mission) {
  const { id } = mission;
  if (applying.has(id) || alreadyApplied.has(id) || mission.ownMission || mission.applicationStatus) return;
  applying.add(id);
  applicationErrors.delete(id);

  try {
    const response = await sessionStore.fetchAuthenticated(`api/mission/${id}/applications`, { method: "POST" });
    if (!response || response.status === 401) return;
    if (response.status === 409) {
      alreadyApplied.add(id);
      return;
    }
    if (response.status === 404) {
      applicationErrors.set(id, "Cette mission n’est plus disponible.");
      return;
    }
    if (!response.ok) throw new Error();

    const { status }: { status: ApplicationStatus } = await response.json();
    const currentMission = missionPage.value?.missions.find((item) => item.id === id);
    if (currentMission) currentMission.applicationStatus = status;
    if (props.workspace === "applications") listVersion.value += 1;
    toast.add({ severity: "success", summary: "Candidature envoyée.", life: 3500 });
  } catch {
    applicationErrors.set(id, "Impossible d’envoyer ta candidature. Réessaie.");
  } finally {
    applying.delete(id);
  }
}
</script>

<template>
  <main class="px-5 py-10 text-slate-950 sm:px-8 sm:py-14">
    <Toast :breakpoints="{ '480px': { width: 'calc(100vw - 2rem)', right: '1rem' } }" />
    <div class="mx-auto grid max-w-4xl gap-6">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-3xl font-bold tracking-tight">{{ sections[workspace].title }}</h1>
        <MissionCreationForm v-if="workspace === 'myMissions'" @saved="missionCreated" />
      </header>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <template v-else-if="missionPage">
        <ul v-if="missionPage.missions.length" class="grid gap-3">
          <li v-for="mission in missionPage.missions" :key="mission.id" class="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="break-words text-lg font-bold">{{ mission.title }}</h2>
              <span class="font-semibold text-violet-900">{{ euro.format(Number(mission.price)) }}</span>
            </div>
            <p class="text-sm text-slate-600">{{ mission.location }} · {{ missionDate.format(new Date(mission.datetime)) }}</p>
            <p class="whitespace-pre-wrap break-words text-sm text-slate-700">{{ mission.description }}</p>
            <div v-if="workspace === 'myMissions'" class="flex flex-wrap justify-end gap-2">
              <MissionCreationForm :mission="mission" @saved="missionUpdated" />
              <Button label="Supprimer" severity="danger" outlined @click="confirmDelete(mission)" />
            </div>
            <MissionCandidates v-if="workspace === 'myMissions'" :mission-id="mission.id" />
            <div v-if="workspace === 'feed'" class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <MissionAuthor
                :id="mission.authorId"
                :name="mission.authorName"
                :avatar-url="mission.authorAvatarUrl"
                :has-public-profile="mission.authorHasPublicProfile"
              />
              <div class="ml-auto grid justify-items-end gap-2">
                <Badge
                  v-if="mission.applicationStatus"
                  :value="`Candidature ${statuses[mission.applicationStatus].label.toLowerCase()}`"
                  :severity="statuses[mission.applicationStatus].tone"
                />
                <Badge v-else-if="alreadyApplied.has(mission.id)" value="Candidature déjà envoyée" severity="info" />
                <span v-else-if="mission.ownMission" class="text-sm font-semibold text-slate-600">Ta mission</span>
                <Button v-else label="Postuler" size="small" :loading="applying.has(mission.id)" @click="apply(mission)" />
                <Message v-if="applicationErrors.has(mission.id)" severity="error">
                  {{ applicationErrors.get(mission.id) }}
                </Message>
              </div>
            </div>
          </li>
        </ul>
        <p v-else class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">{{ sections[workspace].empty }}</p>
        <RoutePaginator :page="page" :page-size="missionPage.pageSize" :total-records="missionPage.totalRecords" />
      </template>
      <template v-else-if="applications">
        <ul v-if="applications.length" class="grid gap-3">
          <li v-for="application in applications" :key="application.id" class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div>
              <h2 class="font-bold">{{ application.missionTitle || `Mission n° ${application.missionId}` }}</h2>
              <p class="mt-1 text-sm text-slate-600">Envoyée le {{ dateFormat.format(new Date(application.createdAt)) }}</p>
            </div>
            <Badge :value="statuses[application.status]?.label ?? application.status" :severity="statuses[application.status]?.tone ?? 'secondary'" />
          </li>
        </ul>
        <p v-else class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">{{ sections[workspace].empty }}</p>
      </template>
      <p v-else-if="workspace === 'messages'" class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">
        {{ sections[workspace].empty }}
      </p>
      <p v-else role="status">Chargement…</p>
    </div>
    <Dialog
      v-model:visible="deleteOpen"
      header="Supprimer la mission"
      modal
      :closable="!deleting"
      :close-on-escape="!deleting"
      class="w-[min(94vw,28rem)]"
    >
      <div class="grid gap-4">
        <p>Supprimer « {{ deleteTarget?.title }} » ?</p>
        <Message v-if="deleteError" severity="error">{{ deleteError }}</Message>
        <div class="flex flex-wrap justify-end gap-2">
          <Button label="Annuler" outlined :disabled="deleting" @click="deleteOpen = false" />
          <Button label="Supprimer" severity="danger" :loading="deleting" @click="deleteMission" />
        </div>
      </div>
    </Dialog>
  </main>
</template>
