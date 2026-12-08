<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import Badge from "primevue/badge";
import Message from "primevue/message";
import RoutePaginator from "./components/RoutePaginator.vue";
import { useSessionStore } from "./stores/session";

type Mission = { id: number; title: string; description: string; location: string; datetime: string; price: string };
type Application = { id: string; missionId: string; createdAt: string; status: keyof typeof statuses };
type MissionPage = { missions: Mission[]; totalRecords: number; pageSize: number };
type Workspace = "feed" | "myMissions" | "applications" | "messages";

const props = defineProps<{ workspace: Workspace }>();
const sections = {
  feed: { title: "Fil des missions", empty: "Aucune mission à afficher." },
  myMissions: { title: "Mes missions créées", empty: "Tu n’as encore créé aucune mission." },
  applications: { title: "Mes candidatures", empty: "Tu n’as encore envoyé aucune candidature." },
  messages: { title: "Messagerie", empty: "La messagerie n’est pas encore disponible." },
};
const statuses = {
  PENDING: { label: "En attente", tone: "warn" },
  ACCEPTED: { label: "Acceptée", tone: "success" },
  REJECTED: { label: "Refusée", tone: "danger" },
  WITHDRAWN: { label: "Retirée", tone: "secondary" },
} as const;
const sessionStore = useSessionStore();
const route = useRoute();
const page = computed(() => {
  if (props.workspace !== "feed" && props.workspace !== "myMissions") return 1;
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 && value <= 1_000_000 ? value : 1;
});
const missionPage = ref<MissionPage>();
const applications = ref<Application[]>();
const error = ref("");
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const missionDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });

watch([() => props.workspace, page], async ([workspace, currentPage], _, onCleanup) => {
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
</script>

<template>
  <main class="px-5 py-10 text-slate-950 sm:px-8 sm:py-14">
    <div class="mx-auto grid max-w-4xl gap-6">
      <h1 class="text-3xl font-bold tracking-tight">{{ sections[workspace].title }}</h1>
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
          </li>
        </ul>
        <p v-else class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">{{ sections[workspace].empty }}</p>
        <RoutePaginator :page="page" :page-size="missionPage.pageSize" :total-records="missionPage.totalRecords" />
      </template>
      <template v-else-if="applications">
        <ul v-if="applications.length" class="grid gap-3">
          <li v-for="application in applications" :key="application.id" class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div>
              <h2 class="font-bold">Mission n° {{ application.missionId }}</h2>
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
  </main>
</template>
