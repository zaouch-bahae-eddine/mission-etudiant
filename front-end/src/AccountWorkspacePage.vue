<script lang="ts">
import type { ApplicationStatus } from "./missionApplications";
import type { MissionImage } from "./missionImages";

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
  status?: "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  ownMission?: boolean;
  applicationStatus?: ApplicationStatus | null;
  images?: MissionImage[];
  categoryId?: number | null;
};
type MissionPage = { missions: Mission[]; totalRecords: number; pageSize: number; nextCursor?: string | null };

const feedScrollBySession = new WeakMap<object, {
  query: string;
  filters: Record<string, string | undefined>;
  list: MissionPage;
  heights: Map<number, number>;
  top: number;
  anchor?: { id: number; offset: number };
}>();
</script>

<script setup lang="ts">
import { PhArrowUp, PhArrowsClockwise, PhCheck, PhMagnifyingGlass, PhPaperPlaneRight, PhTrash, PhX } from "@phosphor-icons/vue";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import Badge from "primevue/badge";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import InputText from "primevue/inputtext";
import Message from "primevue/message";
import Tab from "primevue/tab";
import TabList from "primevue/tablist";
import TabPanel from "primevue/tabpanel";
import TabPanels from "primevue/tabpanels";
import Tabs from "primevue/tabs";
import Toast from "primevue/toast";
import { useToast } from "primevue/usetoast";
import applicationsMascot from "./assets/Taupe-clipboard-stylo.png";
import publishedMissionMascot from "./assets/Taupe-annonce-publiee.png";
import PageHeader from "./components/PageHeader.vue";
import MissionAuthor from "./components/MissionAuthor.vue";
import MissionCandidates from "./components/MissionCandidates.vue";
import MissionContact from "./components/MissionContact.vue";
import MissionCreationForm from "./components/MissionCreationForm.vue";
import MissionGallery from "./components/MissionGallery.vue";
import MissionFeedFiltersForm from "./components/MissionFeedFilters.vue";
import MissionCategoryLabel from "./components/MissionCategoryLabel.vue";
import MissionCardContent from "./components/MissionCardContent.vue";
import MissionCardSkeleton from "./components/MissionCardSkeleton.vue";
import MissionSchedule from "./components/MissionSchedule.vue";
import RoutePaginator from "./components/RoutePaginator.vue";
import ReviewForm from "./components/ReviewForm.vue";
import { applicationStatuses as statuses, type ApplicationPage } from "./missionApplications";
import { useMessagingSocket } from "./messaging";
import { missionFeedFilterQuery, readMissionFeedFilters, type MissionFeedFilters } from "./missionFeedFilters";
import { fetchEligibleReviews, type ReviewTarget } from "./reviews";
import { Routes } from "./router";
import { useSessionStore } from "./stores/session";
import { useVirtualMissionList } from "./useVirtualMissionList";

type Application = { id: string; missionId: string; missionTitle: string | null; missionCategoryId?: number | null; mission: Mission | null; createdAt: string; status: ApplicationStatus };
type Workspace = "feed" | "detail" | "myMissions" | "applications";

const props = defineProps<{ workspace: Workspace }>();
defineSlots<{ "mission-content"?: (props: { mission: Mission }) => unknown }>();
const sections = {
  feed: { title: "Trouver une mission", empty: "Aucune mission à afficher." },
  detail: { title: "Détails de la mission", empty: "Cette mission n’est plus disponible." },
  myMissions: { title: "Mes missions publiées", empty: "Tu n’as encore créé aucune mission." },
  applications: { title: "Mes candidatures", empty: "Tu n’as encore envoyé aucune candidature." },
};
const sessionStore = useSessionStore();
const reviewTargets = ref<ReviewTarget[]>([]);
const reviewVersion = ref(0);
const eligibleRecipients = computed(() => {
  const byMission = new Map<number, number[]>();
  for (const { missionId, reviewedUserId } of reviewTargets.value) {
    const recipients = byMission.get(missionId) ?? [];
    recipients.push(reviewedUserId);
    byMission.set(missionId, recipients);
  }
  return byMission;
});

watch([() => props.workspace, () => sessionStore.session, reviewVersion], async ([workspace, session], _, onCleanup) => {
  reviewTargets.value = [];
  if (!session || (workspace !== "myMissions" && workspace !== "applications")) return;
  const request = new AbortController();
  onCleanup(() => request.abort());
  try {
    const targets = await fetchEligibleReviews(request.signal);
    if (!request.signal.aborted) reviewTargets.value = targets;
  } catch {
    // Eligibility must be confirmed by the API before showing the form.
  }
}, { immediate: true });

function reviewClosed(missionId: number) {
  reviewTargets.value = reviewTargets.value.filter((target) => target.missionId !== missionId);
}

const toast = useToast();
const route = useRoute();
const router = useRouter();
const messaging = useMessagingSocket();
const conversationIds = ref<Map<string, string>>();
const contactError = ref("");
const canContact = computed(() => props.workspace === "feed" || props.workspace === "detail" || props.workspace === "applications");
const focusedMission = computed(() => {
  const value = props.workspace === "detail" ? route.params.id
    : props.workspace === "myMissions" ? route.query.mission : undefined;
  return typeof value === "string" ? value : undefined;
});
const sourceConversation = computed(() => {
  const value = route.query.conversation;
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) ? value : undefined;
});
let contactVersion = 0;
const loadedContactMissions = reactive(new Set<string>());
const contactsToRefresh = new Set<string>();

function contactKey(missionId: string | number, authorId: string | number | null) {
  return `${missionId}:${authorId}`;
}

async function loadContacts(refresh = false) {
  if (!canContact.value || !messaging.connected.value) return;
  const version = ++contactVersion;
  contactError.value = "";
  const missionIds = [...new Set((props.workspace === "applications"
    ? visibleApplications.value.flatMap(({ mission }) => mission ? [mission.id] : [])
    : missionPage.value?.missions.map(({ id }) => id) ?? []).map(String))].sort();
  if (!missionIds.length) {
    loadedContactMissions.clear();
    contactsToRefresh.clear();
    conversationIds.value = undefined;
    return;
  }
  if (refresh) {
    for (const id of missionIds) contactsToRefresh.add(id);
  }
  const pending = missionIds.filter((id) => contactsToRefresh.has(id) || !loadedContactMissions.has(id));
  const ids = new Map(conversationIds.value);
  try {
    for (let index = 0; index < pending.length; index += 12) {
      const batch = pending.slice(index, index + 12);
      const { conversations } = await messaging.listMatchingConversations(
        { missionIds: batch }, () => version === contactVersion,
      );
      if (version !== contactVersion) return;
      const batchIds = new Map<string, string>();
      for (const conversation of conversations) {
        const key = contactKey(conversation.missionId, conversation.recipientId);
        if (!batchIds.has(key)) batchIds.set(key, conversation.id);
      }
      for (const [key, id] of batchIds) ids.set(key, id);
    }
    for (const id of pending) {
      loadedContactMissions.add(id);
      contactsToRefresh.delete(id);
    }
    conversationIds.value = ids;
  } catch {
    if (version === contactVersion) contactError.value = "Impossible de charger les conversations.";
  }
}

function conversationStarted(mission: Mission | null, id: string) {
  if (!mission) return;
  contactVersion++;
  conversationIds.value?.set(contactKey(mission.id, mission.authorId), id);
  void loadContacts(true);
}

watch(canContact, (enabled) => {
  if (enabled) {
    messaging.connect();
  } else {
    contactVersion++;
    loadedContactMissions.clear();
    contactsToRefresh.clear();
    conversationIds.value = undefined;
    contactError.value = "";
    messaging.close();
  }
}, { immediate: true });
watch(messaging.connected, (online) => {
  if (online) void loadContacts(true);
});
messaging.socket.on("conversation:new", () => void loadContacts(true));

const requestedPage = computed(() => {
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 && value <= 1_000_000 ? value : 1;
});
const page = computed(() => props.workspace === "myMissions" ? requestedPage.value : 1);
const feedFilters = computed(() => readMissionFeedFilters(route.query));
const feedNavigationQuery = computed(() => missionFeedFilterQuery(feedFilters.value));
const fromFeed = computed(() => route.query.fromFeed === "1");
const feedReturnQuery = computed(() => {
  const session = sessionStore.session;
  return fromFeed.value ? feedNavigationQuery.value : (session && feedScrollBySession.get(session)?.filters) || {};
});
const showBackToTop = ref(false);
const missionList = ref<HTMLUListElement>();

watch(() => props.workspace, (workspace, _, onCleanup) => {
  if (workspace !== "feed") {
    showBackToTop.value = false;
    return;
  }
  const update = () => { showBackToTop.value = window.scrollY > 320; };
  update();
  window.addEventListener("scroll", update, { passive: true });
  onCleanup(() => window.removeEventListener("scroll", update));
}, { immediate: true });

function scrollToTop() {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
}
const feedSearch = computed(() => {
  if (props.workspace !== "feed") return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(feedNavigationQuery.value)) {
    if (value) params.set(key, value);
  }
  return params.toString();
});

onBeforeRouteLeave(() => {
  const session = sessionStore.session;
  if (session && missionPage.value && props.workspace === "feed") {
    const visibleCard = Array.from(missionList.value?.querySelectorAll<HTMLElement>("[data-mission-id]") ?? []).find((card) =>
      card.getBoundingClientRect().bottom > 0);
    feedScrollBySession.set(session, {
      query: feedSearch.value,
      filters: feedNavigationQuery.value,
      list: missionPage.value,
      heights: new Map(virtualFeed.heights.value),
      top: window.scrollY,
      anchor: visibleCard?.dataset.missionId && visibleCard.getBoundingClientRect().top < window.innerHeight
        ? { id: Number(visibleCard.dataset.missionId), offset: visibleCard.getBoundingClientRect().top }
        : undefined,
    });
  }
});

function applyFeedFilters(filters: MissionFeedFilters) {
  void router.push({ query: { ...route.query, ...missionFeedFilterQuery(filters), page: undefined, cursor: undefined } });
}
const missionPage = ref<MissionPage>();
const feedMissions = computed(() => props.workspace === "feed" ? missionPage.value?.missions ?? [] : []);
const virtualFeed = useVirtualMissionList(feedMissions, missionList);
const displayedMissions = computed(() => props.workspace === "feed" ? virtualFeed.visible.value : missionPage.value?.missions ?? []);
const feedSentinel = ref<HTMLElement>();
const loadingMoreMissions = ref(false);
const moreMissionsError = ref(false);
let moreMissionsRequest: AbortController | undefined;

async function loadMoreMissions() {
  const currentPage = missionPage.value;
  const cursor = currentPage?.nextCursor;
  const session = sessionStore.session;
  if (props.workspace !== "feed" || !currentPage || !cursor || loadingMoreMissions.value) return;
  const request = new AbortController();
  moreMissionsRequest = request;
  loadingMoreMissions.value = true;
  moreMissionsError.value = false;
  const params = new URLSearchParams(feedSearch.value);
  params.set("cursor", cursor);

  try {
    const response = await sessionStore.fetchAuthenticated(`api/mission/feed?${params}`, { signal: request.signal });
    if (!response?.ok) throw new Error();
    const result: Pick<MissionPage, "missions" | "nextCursor"> = await response.json();
    if (request.signal.aborted || sessionStore.session !== session || missionPage.value !== currentPage) return;
    const existing = new Set(currentPage.missions.map(({ id }) => id));
    missionPage.value = {
      ...currentPage,
      missions: [...currentPage.missions, ...result.missions.filter(({ id }) => !existing.has(id))],
      nextCursor: result.nextCursor === cursor ? null : result.nextCursor,
    };
  } catch {
    if (!request.signal.aborted) moreMissionsError.value = true;
  } finally {
    if (moreMissionsRequest === request) {
      moreMissionsRequest = undefined;
      loadingMoreMissions.value = false;
    }
  }
}

watch([feedSentinel, loadingMoreMissions, moreMissionsError], ([sentinel, loading, failed], _, onCleanup) => {
  if (!sentinel || loading || failed || typeof IntersectionObserver === "undefined") return;
  const observer = new IntersectionObserver((entries) => {
    if (entries.some(({ isIntersecting }) => isIntersecting)) void loadMoreMissions();
  }, { rootMargin: "0px 0px 400px" });
  observer.observe(sentinel);
  onCleanup(() => observer.disconnect());
}, { flush: "post" });
const applications = ref<Application[]>();
const applicationCursor = ref<string | null>(null);
const applicationsError = ref("");
const loadingMoreApplications = ref(false);
let applicationsRequest: AbortController | undefined;
const applicationTitle = ref("");
const applicationTitleQuery = ref("");
const applicationStatus = ref<ApplicationStatus | "">("");
const applicationTabs = ["", ...Object.keys(statuses) as ApplicationStatus[]] as const;
const visibleApplications = computed(() => applications.value ?? []);
const applicationQuery = computed(() => {
  if (props.workspace !== "applications") return "";
  const params = new URLSearchParams();
  if (applicationTitleQuery.value) params.set("q", applicationTitleQuery.value);
  if (applicationStatus.value) params.set("status", applicationStatus.value);
  return params.toString();
});
watch([() => missionPage.value?.missions, visibleApplications], () => void loadContacts());
watch(applicationTitle, (title, _, onCleanup) => {
  const timer = setTimeout(() => { applicationTitleQuery.value = title.trim(); }, 250);
  onCleanup(() => clearTimeout(timer));
});

function applicationListPath(query: string, cursor?: string) {
  const params = new URLSearchParams(query);
  if (cursor) params.set("cursor", cursor);
  return params.size ? `api/mission-applications/me?${params}` : "api/mission-applications/me";
}

async function loadMoreApplications() {
  const request = applicationsRequest;
  const cursor = applicationCursor.value;
  if (!request || request.signal.aborted || !cursor || loadingMoreApplications.value) return;
  const query = applicationQuery.value;
  loadingMoreApplications.value = true;
  applicationsError.value = "";
  try {
    const response = await sessionStore.fetchAuthenticated(applicationListPath(query, cursor), { signal: request.signal });
    if (!response?.ok) throw new Error();
    const result: ApplicationPage<Application> = await response.json();
    if (request.signal.aborted) return;
    const existing = new Set(visibleApplications.value.map(({ id }) => id));
    applications.value = [...visibleApplications.value, ...result.applications.filter(({ id }) => !existing.has(id))];
    applicationCursor.value = result.nextCursor === cursor ? null : result.nextCursor;
  } catch {
    if (!request.signal.aborted) applicationsError.value = "Impossible de charger les candidatures suivantes.";
  } finally {
    if (!request.signal.aborted) loadingMoreApplications.value = false;
  }
}
const error = ref("");
const deleteTarget = ref<Mission>();
const deleteOpen = ref(false);
const deleting = ref(false);
const deleteError = ref("");
const listVersion = ref(0);
const completing = reactive(new Set<number>());
const completionErrors = reactive(new Map<number, string>());
const applying = reactive(new Set<number>());
const alreadyApplied = reactive(new Set<number>());
const applicationErrors = reactive(new Map<number, string>());
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });

watch([() => props.workspace, page, listVersion, focusedMission, feedSearch, applicationQuery, () => sessionStore.session], async ([workspace, currentPage, , missionId, feedQuery, applicationsQuery, session], _, onCleanup) => {
  missionPage.value = undefined;
  virtualFeed.heights.value = new Map();
  applications.value = undefined;
  applicationCursor.value = null;
  applicationsError.value = "";
  loadingMoreApplications.value = false;
  error.value = "";
  loadedContactMissions.clear();
  contactsToRefresh.clear();
  conversationIds.value = undefined;
  contactVersion++;
  loadingMoreMissions.value = false;
  moreMissionsError.value = false;
  if ((workspace === "detail" || missionId !== undefined) && (!missionId || !/^[1-9]\d{0,9}$/.test(missionId))) {
    error.value = "Cette mission n’est plus disponible.";
    return;
  }
  const request = new AbortController();
  applicationsRequest = workspace === "applications" ? request : undefined;
  onCleanup(() => {
    request.abort();
    moreMissionsRequest?.abort();
    moreMissionsRequest = undefined;
  });
  if (workspace === "feed" && session) {
    const savedScroll = feedScrollBySession.get(session);
    if (savedScroll?.query === feedQuery) {
      feedScrollBySession.delete(session);
      virtualFeed.heights.value = savedScroll.heights;
      missionPage.value = savedScroll.list;
      await nextTick();
      if (request.signal.aborted) return;
      if (!savedScroll.anchor || !virtualFeed.scrollToMission(savedScroll.anchor.id, savedScroll.anchor.offset)) {
        window.scrollTo({ top: savedScroll.top, behavior: "instant" });
        virtualFeed.updateViewport();
      } else {
        await nextTick();
        if (request.signal.aborted) return;
        const card = document.getElementById(`mission-card-${savedScroll.anchor.id}`);
        if (card) {
          window.scrollBy({ top: card.getBoundingClientRect().top - savedScroll.anchor.offset, behavior: "instant" });
          virtualFeed.updateViewport();
        }
      }
      return;
    }
  }
  const apiPath = missionId ? `api/mission/${missionId}`
    : workspace === "applications" ? applicationListPath(applicationsQuery)
      : workspace === "feed" ? `api/mission/feed?${feedQuery}` : `api/mission/me?page=${currentPage}`;

  try {
    const response = await sessionStore.fetchAuthenticated(apiPath, { signal: request.signal });
    if (!response || response.status === 401 || request.signal.aborted) return;
    if (response.status === 404 && missionId) {
      error.value = "Cette mission n’est plus disponible.";
      return;
    }
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (request.signal.aborted) return;
    if (missionId) {
      const mission: Mission = data;
      if (workspace === "detail" && mission.ownMission) {
        await router.replace({
          name: Routes.MY_MISSIONS.name,
          query: {
            ...(fromFeed.value ? { ...feedNavigationQuery.value, fromFeed: "1" } : {}),
            mission: missionId,
            conversation: sourceConversation.value,
          },
        });
        return;
      }
      if (workspace === "myMissions" && !mission.ownMission) {
        error.value = "Cette mission ne figure pas dans tes missions créées.";
        return;
      }
      missionPage.value = { missions: [mission], totalRecords: 1, pageSize: 1 };
    } else if (workspace === "applications") {
      const result: ApplicationPage<Application> = data;
      applications.value = result.applications;
      applicationCursor.value = result.nextCursor;
    }
    else {
      missionPage.value = data;
      if (workspace === "feed") window.scrollTo({ top: 0 });
    }
  } catch {
    if (!request.signal.aborted) {
      if (workspace === "applications") applicationsError.value = "Impossible de charger les candidatures.";
      else error.value = "Impossible de charger cette page.";
    }
  }
}, { immediate: true });

function missionCreated() {
  toast.add({ severity: "success", summary: "Mission publiée.", life: 3500 });
  if (focusedMission.value) void router.replace({ name: Routes.MY_MISSIONS.name });
  else if (page.value === 1) listVersion.value += 1;
  else void router.replace({ query: { ...route.query, page: undefined } });
}

function missionUpdated() {
  toast.add({ severity: "success", summary: "Mission modifiée.", life: 3500 });
  listVersion.value += 1;
}

function canComplete(mission: Mission) {
  return mission.status === "OPEN" || mission.status === "ASSIGNED" || mission.status === "IN_PROGRESS";
}

async function completeMission(mission: Mission) {
  const { id } = mission;
  if (!canComplete(mission) || completing.has(id)) return;
  completing.add(id);
  completionErrors.delete(id);
  try {
    const response = await sessionStore.fetchAuthenticated(`api/mission/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "COMPLETED" }),
    });
    if (!response || response.status === 401) return;
    if (response.status === 404) {
      completionErrors.set(id, "Cette mission n’est plus disponible.");
      return;
    }
    if (!response.ok) throw new Error();
    const currentMission = missionPage.value?.missions.find((item) => item.id === id);
    if (currentMission) currentMission.status = "COMPLETED";
    reviewVersion.value++;
    toast.add({ severity: "success", summary: "Mission terminée.", life: 3500 });
  } catch {
    completionErrors.set(id, "Impossible de terminer la mission. Réessaie.");
  } finally {
    completing.delete(id);
  }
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
    if (focusedMission.value) await router.replace({ name: Routes.MY_MISSIONS.name });
    else listVersion.value += 1;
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
    const session = sessionStore.session;
    const savedMission = session && feedScrollBySession.get(session)?.list.missions.find((item) => item.id === id);
    if (savedMission) savedMission.applicationStatus = status;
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
    <div v-if="showBackToTop" class="fixed right-6 bottom-6 z-20 hidden lg:block">
      <Button type="button" aria-label="Retour en haut" title="Retour en haut" rounded class="shadow-md" @click="scrollToTop">
        <template #icon><PhArrowUp class="size-5" aria-hidden="true" /></template>
      </Button>
    </div>
    <Toast :breakpoints="{ '480px': { width: 'calc(100vw - 2rem)', right: '1rem' } }" />
    <div class="mx-auto grid max-w-[896px] gap-6">
      <PageHeader v-if="workspace === 'feed'" :title="sections.feed.title" />
      <PageHeader
        v-else-if="workspace === 'applications'" :title="sections.applications.title"
        description="Retrouve tes candidatures et suis leur statut."
        :illustration="{ src: applicationsMascot, width: 1448, height: 1086 }"
      />
      <PageHeader
        v-else-if="workspace === 'myMissions'" :title="sections.myMissions.title"
        description="Publie tes missions et suis les candidatures reçues."
        :illustration="{ src: publishedMissionMascot, width: 1536, height: 1024 }"
      />
      <header v-else class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-3xl font-bold tracking-tight">{{ sections[workspace].title }}</h1>
      </header>
      <div v-if="workspace === 'myMissions'" class="flex justify-end">
        <MissionCreationForm @saved="missionCreated" />
      </div>
      <MissionFeedFiltersForm v-if="workspace === 'feed'" :filters="feedFilters" @apply="applyFeedFilters" />
      <nav v-if="focusedMission" aria-label="Retour" class="flex flex-wrap gap-4 text-sm font-semibold text-violet-800">
        <RouterLink v-if="sourceConversation" :to="{ name: Routes.MESSAGES.name, query: { conversation: sourceConversation } }" class="hover:underline">
          ← Retour à la conversation
        </RouterLink>
        <RouterLink v-if="workspace === 'myMissions'" :to="{ name: Routes.MY_MISSIONS.name }" class="hover:underline">
          Toutes mes missions
        </RouterLink>
        <RouterLink
          :to="{ name: Routes.MISSIONS.name, query: feedReturnQuery }" class="hover:underline"
        >Fil des missions</RouterLink>
      </nav>
      <div v-if="canContact && (contactError || messaging.connectionError.value)" class="grid justify-items-start gap-2">
        <Message severity="error">{{ contactError || messaging.connectionError.value }}</Message>
        <Button
          label="Recharger les conversations" size="small" outlined
          @click="messaging.connected.value ? loadContacts() : messaging.connect()"
        >
          <template #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <template v-else-if="missionPage">
        <ul
          v-if="missionPage.missions.length" ref="missionList" class="grid gap-[12px]"
          :style="workspace === 'feed' ? virtualFeed.padding.value : undefined"
        >
          <li v-for="(mission, index) in displayedMissions" :id="`mission-card-${mission.id}`" :key="mission.id"
            :data-mission-id="workspace === 'feed' ? mission.id : undefined"
            :aria-posinset="workspace === 'feed' ? virtualFeed.range.value.start + index + 1 : undefined"
            :aria-setsize="workspace === 'feed' ? (missionPage.nextCursor ? -1 : missionPage.missions.length) : undefined"
            class="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5">
            <slot name="mission-content" :mission="mission">
              <MissionCardContent
                v-if="workspace === 'feed'" :mission="mission"
                :to="{ name: Routes.MISSION_DETAILS.name, params: { id: mission.id }, query: { ...feedNavigationQuery, fromFeed: '1' } }"
              />
              <template v-else>
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 class="break-words text-lg font-bold">{{ mission.title }}</h2>
                  <span class="inline-flex rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900">{{ euro.format(Number(mission.price)) }}</span>
                </div>
                <MissionSchedule :location="mission.location" :datetime="mission.datetime" />
                <MissionGallery v-if="workspace === 'myMissions' && mission.images?.length" :images="mission.images" />
                <MissionCategoryLabel :category-id="mission.categoryId" />
                <p class="whitespace-pre-wrap break-words text-sm text-slate-700">{{ mission.description }}</p>
              </template>
            </slot>
            <div v-if="workspace === 'myMissions'" class="flex flex-wrap justify-end gap-2">
              <Badge v-if="mission.status === 'COMPLETED'" value="Terminée" severity="success" class="self-center" />
              <Button
                v-else-if="canComplete(mission)" label="Marquer comme terminée" severity="success" outlined
                :loading="completing.has(mission.id)" @click="completeMission(mission)"
              >
                <template #icon><PhCheck class="size-4 shrink-0" aria-hidden="true" /></template>
              </Button>
              <MissionCreationForm :mission="mission" @saved="missionUpdated" @changed="listVersion++" />
              <Button label="Supprimer" severity="danger" outlined @click="confirmDelete(mission)">
                <template #icon><PhTrash class="size-4 shrink-0" aria-hidden="true" /></template>
              </Button>
            </div>
            <Message v-if="completionErrors.has(mission.id)" severity="error">{{ completionErrors.get(mission.id) }}</Message>
            <MissionCandidates
              v-if="workspace === 'myMissions'" :mission-id="mission.id"
              :reviewed-user-ids="eligibleRecipients.get(mission.id) ?? []"
              @review-closed="reviewClosed(mission.id)" @decision-changed="reviewVersion++"
            />
            <div v-if="canContact" class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <MissionAuthor
                :id="mission.authorId"
                :name="mission.authorName"
                :avatar-url="mission.authorAvatarUrl"
                :has-public-profile="mission.authorHasPublicProfile"
              />
              <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
                <MissionContact
                  v-if="!mission.ownMission && conversationIds && loadedContactMissions.has(String(mission.id))"
                  :mission="mission" :recipient-id="mission.authorId" :recipient-name="mission.authorName"
                  :recipient-avatar-url="mission.authorAvatarUrl"
                  :conversation-id="conversationIds.get(contactKey(mission.id, mission.authorId))"
                  @started="conversationStarted(mission, $event)"
                />
                <Badge
                  v-if="mission.applicationStatus"
                  :value="`Candidature ${statuses[mission.applicationStatus].label.toLowerCase()}`"
                  :severity="statuses[mission.applicationStatus].tone"
                />
                <Badge v-else-if="alreadyApplied.has(mission.id)" value="Candidature déjà envoyée" severity="info" />
                <span v-else-if="mission.ownMission" class="text-sm font-semibold text-slate-600">Ma mission</span>
                <Button v-else label="Postuler" size="small" :loading="applying.has(mission.id)" @click="apply(mission)">
                  <template #icon><PhPaperPlaneRight class="size-4 shrink-0" aria-hidden="true" /></template>
                </Button>
                <Message v-if="applicationErrors.has(mission.id)" severity="error" class="basis-full">
                  {{ applicationErrors.get(mission.id) }}
                </Message>
              </div>
            </div>
          </li>
        </ul>
        <p v-else class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">{{ sections[workspace].empty }}</p>
        <div v-if="workspace === 'feed' && missionPage.nextCursor" ref="feedSentinel" class="grid justify-items-center gap-2">
          <Message v-if="moreMissionsError" severity="error">Impossible de charger les missions suivantes.</Message>
          <div v-if="loadingMoreMissions" class="grid w-full gap-3" role="status">
            <span class="sr-only">Chargement des missions suivantes…</span>
            <MissionCardSkeleton v-for="placeholder in 2" :key="placeholder" variant="feed" />
          </div>
          <Button
            v-else type="button" size="small" outlined
            :label="moreMissionsError ? 'Réessayer' : 'Charger plus de missions'" @click="loadMoreMissions"
          />
        </div>
        <RoutePaginator v-else-if="workspace === 'myMissions' && !focusedMission" :page="page" :page-size="missionPage.pageSize" :total-records="missionPage.totalRecords" />
      </template>
      <template v-else-if="workspace === 'applications'">
        <label class="grid gap-1 text-sm font-semibold">
          Rechercher par titre
          <span class="relative min-w-0">
            <PhMagnifyingGlass class="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <InputText v-model="applicationTitle" type="search" maxlength="120" placeholder="Titre de la mission" class="w-full pl-9!" />
          </span>
        </label>
        <Tabs v-model:value="applicationStatus" scrollable lazy class="min-w-0">
          <TabList
            aria-label="Statut des candidatures"
            :pt="{ root: { class: 'overflow-hidden rounded-xl border border-violet-200 bg-white' }, content: { class: 'border-0! bg-transparent!' }, activeBar: { class: 'hidden!' } }"
          >
            <Tab
              v-for="status in applicationTabs" :key="status" :value="status"
              :pt="{ root: { class: 'shrink-0 border-0! px-4! py-2!' } }"
              :class="applicationStatus === status ? 'bg-violet-100! text-violet-900!' : 'bg-white! hover:bg-violet-50!'"
            >
              {{ status ? statuses[status].label : "Tous les statuts" }}
            </Tab>
          </TabList>
          <TabPanels :pt="{ root: { class: 'bg-transparent! px-0! pt-3!' } }">
            <TabPanel v-for="status in applicationTabs" :key="status" :value="status">
              <ul v-if="visibleApplications.length" class="grid gap-3" :aria-busy="loadingMoreApplications">
                <li v-for="application in visibleApplications" :key="application.id" class="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5">
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 class="font-bold wrap-anywhere">
                        <RouterLink
                          v-if="application.mission" :to="{ name: Routes.MISSION_DETAILS.name, params: { id: application.mission.id } }"
                          class="text-violet-900 hover:underline"
                        >{{ application.mission.title }}</RouterLink>
                        <template v-else>{{ application.missionTitle || `Mission n° ${application.missionId}` }}</template>
                      </h2>
                      <p class="mt-1 text-sm text-slate-600">Envoyée le {{ dateFormat.format(new Date(application.createdAt)) }}</p>
                    </div>
                    <Badge :value="statuses[application.status]?.label ?? application.status" :severity="statuses[application.status]?.tone ?? 'secondary'" />
                  </div>
                  <MissionCategoryLabel :category-id="application.missionCategoryId ?? application.mission?.categoryId" />
                  <template v-if="application.mission">
                    <div class="flex flex-wrap items-baseline justify-between gap-2">
                      <MissionSchedule :location="application.mission.location" :datetime="application.mission.datetime" />
                      <span class="inline-flex rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900">{{ euro.format(Number(application.mission.price)) }}</span>
                    </div>
                    <p class="whitespace-pre-wrap wrap-anywhere text-sm text-slate-700">{{ application.mission.description }}</p>
                    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                      <MissionAuthor
                        :id="application.mission.authorId" :name="application.mission.authorName"
                        :avatar-url="application.mission.authorAvatarUrl" :has-public-profile="application.mission.authorHasPublicProfile"
                      />
                      <MissionContact
                        v-if="conversationIds" :mission="application.mission"
                        :recipient-id="application.mission.authorId" :recipient-name="application.mission.authorName"
                        :recipient-avatar-url="application.mission.authorAvatarUrl"
                        :conversation-id="conversationIds.get(contactKey(application.mission.id, application.mission.authorId))"
                        @started="conversationStarted(application.mission, $event)"
                      />
                      <ReviewForm
                        v-if="application.status === 'ACCEPTED' && eligibleRecipients.get(application.mission.id)?.includes(application.mission.authorId)"
                        :mission-id="application.mission.id" :reviewed-user-id="application.mission.authorId"
                        :recipient-name="application.mission.authorName"
                        @saved="reviewClosed(application.mission.id)" @unavailable="reviewClosed(application.mission.id)"
                      />
                    </div>
                  </template>
                  <p v-else class="text-sm text-slate-600">Cette mission n’est plus disponible.</p>
                </li>
              </ul>
              <div v-else-if="!applications && !applicationsError" role="status" class="grid gap-3">
                <span class="sr-only">Chargement des candidatures…</span>
                <MissionCardSkeleton v-for="placeholder in 2" :key="placeholder" variant="applications" />
              </div>
              <p v-else-if="applications && !applicationCursor" role="status" class="rounded-2xl border border-slate-200 bg-white p-5 text-slate-700">
                {{ applicationQuery ? "Aucune candidature ne correspond aux filtres." : sections.applications.empty }}
              </p>
              <span v-if="applications" role="status" class="sr-only">
                {{ loadingMoreApplications ? "Chargement des candidatures suivantes…" : `${visibleApplications.length} candidature(s) affichée(s).` }}
              </span>
              <div v-if="applicationCursor || applicationsError" class="mt-3 grid justify-items-start gap-2">
                <Message v-if="applicationsError" severity="error">{{ applicationsError }}</Message>
                <Button
                  type="button" size="small" outlined :loading="loadingMoreApplications"
                  :label="applicationsError ? 'Réessayer' : 'Charger plus de candidatures'"
                  @click="applicationCursor ? loadMoreApplications() : listVersion++"
                />
              </div>
            </TabPanel>
          </TabPanels>
        </Tabs>
      </template>
      <div v-else role="status" class="grid gap-3">
        <span class="sr-only">Chargement…</span>
        <MissionCardSkeleton
          v-for="placeholder in workspace === 'detail' || focusedMission ? 1 : 2"
          :key="placeholder" :variant="workspace" :focused="!!focusedMission"
        />
      </div>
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
          <Button label="Annuler" outlined :disabled="deleting" @click="deleteOpen = false">
            <template #icon><PhX class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
          <Button label="Supprimer" severity="danger" :loading="deleting" @click="deleteMission">
            <template #icon><PhTrash class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
        </div>
      </div>
    </Dialog>
  </main>
</template>
