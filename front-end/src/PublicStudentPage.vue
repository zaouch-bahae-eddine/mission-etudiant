<script setup lang="ts">
import { PhArrowLeft, PhArrowRight, PhChatsCircle, PhInfo, PhPaperPlaneRight, PhStar } from "@phosphor-icons/vue";
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import Chip from "primevue/chip";
import Badge from "primevue/badge";
import Button from "primevue/button";
import Message from "primevue/message";
import { useToast } from "primevue/usetoast";
import AvailabilitySummary from "./components/AvailabilitySummary.vue";
import ProfileField from "./components/ProfileField.vue";
import PublicStudentAvatar from "./components/PublicStudentAvatar.vue";
import VerifiedProfileBadge from "./components/VerifiedProfileBadge.vue";
import MissionContact from "./components/MissionContact.vue";
import MissionSchedule from "./components/MissionSchedule.vue";
import MissionCategoryLabel from "./components/MissionCategoryLabel.vue";
import RoutePaginator from "./components/RoutePaginator.vue";
import ReviewsSection from "./components/ReviewsSection.vue";
import { fetchReviewPage, toReview, type ReviewResponse } from "./reviews";
import { useMessagingSocket, type Conversation } from "./messaging";
import { useSessionStore } from "./stores/session";
import { useAccountStore } from "./stores/account";
import { applicationStatuses, type ApplicationPage, type ApplicationStatus } from "./missionApplications";
import { fetchPublicStudents, formatHourlyRate, type PublicStudent } from "./publicStudents";
import { Routes } from "./router";

const route = useRoute();
const sourceConversation = computed(() => {
  const id = route.query.conversation;
  return typeof id === "string" && /^[1-9]\d{0,18}$/.test(id) ? id : undefined;
});
const session = useSessionStore();
const account = useAccountStore();
const toast = useToast();
const profile = ref<PublicStudent | null>();
const extraReviews = ref<ReviewResponse[]>([]);
const reviews = computed(() => [...(profile.value?.reviews ?? []), ...extraReviews.value].map(toReview));
const averageRating = computed(() => profile.value?.reviewSummary.average ?? null);
const reviewsCursor = ref<string | null>(null);
const reviewsLoading = ref(false);
const reviewsError = ref(false);
let reviewsRequest: AbortController | undefined;

watch(profile, (current, _, onCleanup) => {
  extraReviews.value = [];
  reviewsCursor.value = current?.reviewsNextCursor ?? null;
  reviewsError.value = false;
  reviewsLoading.value = false;
  onCleanup(() => reviewsRequest?.abort());
}, { flush: "sync" });

async function loadMoreReviews() {
  const id = profile.value?.id;
  const cursor = reviewsCursor.value;
  if (!id || !cursor || reviewsLoading.value) return;
  const request = new AbortController();
  reviewsRequest = request;
  reviewsLoading.value = true;
  reviewsError.value = false;
  try {
    const result = await fetchReviewPage(id, cursor, request.signal);
    if (request.signal.aborted) return;
    const existing = new Set(reviews.value.map(({ id }) => id));
    extraReviews.value.push(...result.reviews.filter(({ id }) => !existing.has(id)));
    reviewsCursor.value = result.nextCursor;
  } catch {
    if (!request.signal.aborted) reviewsError.value = true;
  } finally {
    if (!request.signal.aborted) reviewsLoading.value = false;
  }
}
const ratingFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const error = ref("");
type PublicMission = { id: number; title: string; description: string; location: string; datetime: string; price: string; categoryId?: number | null };
type PublicMissionPage = { missions: PublicMission[]; totalRecords: number; pageSize: number };
const missions = ref<PublicMissionPage | null>();
const missionsError = ref("");
const fullMissionList = computed(() => route.query.vue === "missions");
watch(fullMissionList, () => window.scrollTo({ top: 0 }));
const missionsPage = computed(() => {
  if (!fullMissionList.value) return 1;
  const value = Number(route.query.missionsPage);
  return Number.isInteger(value) && value >= 1 && value <= 1_000_000 ? value : 1;
});
const visibleMissions = computed(() => {
  const rows = missions.value?.missions ?? [];
  return fullMissionList.value ? rows : rows.slice(0, 3);
});
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });

const messaging = useMessagingSocket();
const conversations = ref<Conversation[]>([]);
const messagingUserId = ref("");
const ownProfile = computed(() => !!session.session && !!profile.value
  && String(account.profile?.id ?? messagingUserId.value) === String(profile.value.id));
const latestConversation = computed(() => conversations.value.find((conversation) =>
  conversation.recipientId === String(profile.value?.id),
)?.id);
let conversationVersion = 0;
const sentConversation = ref<{ recipientId: number; id: string; missionId?: number }>();
const conversationLink = computed(() => sentConversation.value?.recipientId === profile.value?.id
  ? sentConversation.value?.id : latestConversation.value);

async function loadConversations() {
  const recipientId = profile.value?.id;
  const version = ++conversationVersion;
  if (!messaging.connected.value || !recipientId) return;
  try {
    const result = await messaging.listMatchingConversations(
      { recipientId: String(recipientId) }, () => version === conversationVersion,
    );
    if (version !== conversationVersion) return;
    messagingUserId.value = result.userId;
    conversations.value = result.conversations;
    sentConversation.value = undefined;
  } catch {
    // Keep the last known conversation available if the socket drops.
  }
}

function missionSent(conversationId: string, missionId?: number) {
  if (profile.value) sentConversation.value = { recipientId: profile.value.id, id: conversationId, missionId };
  void loadConversations();
}

function conversationForMission(missionId: number) {
  if (sentConversation.value?.missionId === missionId) return sentConversation.value.id;
  return conversations.value.find((conversation) =>
    conversation.missionId === String(missionId) && conversation.recipientId === String(profile.value?.id),
  )?.id;
}

const applied = ref(new Map<number, ApplicationStatus | "existing">());
const applying = ref(new Set<number>());
const applicationErrors = ref(new Map<number, string>());
watch(() => session.session, () => {
  applied.value.clear();
  applying.value.clear();
  applicationErrors.value.clear();
}, { flush: "sync" });
const visibleMissionIds = computed(() => visibleMissions.value.map(({ id }) => id).join(","));
watch([() => session.session, visibleMissionIds], async ([currentSession, missionIds], _, onCleanup) => {
  if (!currentSession || !missionIds) return;
  const request = new AbortController();
  onCleanup(() => request.abort());
  try {
    const params = new URLSearchParams({ missionIds });
    const response = await session.fetchAuthenticated(`api/mission-applications/me?${params}`, { signal: request.signal });
    if (!response?.ok) return;
    const { applications: items }: ApplicationPage<{ missionId: string; status: ApplicationStatus }> = await response.json();
    if (request.signal.aborted) return;
    for (const { missionId, status } of items) {
      if (!applied.value.has(Number(missionId))) applied.value.set(Number(missionId), status);
    }
  } catch {
    // The application endpoint still handles duplicate submissions.
  }
}, { immediate: true });

function applicationBadge(missionId: number) {
  const status = applied.value.get(missionId);
  return status === "existing" ? { label: "Candidature déjà envoyée", tone: "info" as const }
    : status ? applicationStatuses[status] : undefined;
}

async function apply(missionId: number) {
  const currentSession = session.session;
  if (!currentSession || ownProfile.value || applying.value.has(missionId) || applied.value.has(missionId)) return;
  applying.value.add(missionId);
  applicationErrors.value.delete(missionId);
  try {
    const response = await session.fetchAuthenticated(`api/mission/${missionId}/applications`, { method: "POST" });
    if (session.session !== currentSession || !response) return;
    if (response.status === 409) {
      applied.value.set(missionId, "existing");
      return;
    }
    if (response.status === 404) {
      applicationErrors.value.set(missionId, "Cette mission n’est plus disponible.");
      return;
    }
    if (!response.ok) throw new Error();
    const { status }: { status: ApplicationStatus } = await response.json();
    if (session.session !== currentSession) return;
    applied.value.set(missionId, status);
    toast.add({ group: "messaging", severity: "success", summary: "Candidature envoyée", life: 3500 });
  } catch {
    if (session.session === currentSession) applicationErrors.value.set(missionId, "Impossible d’envoyer ta candidature. Réessaie.");
  } finally {
    if (session.session === currentSession) applying.value.delete(missionId);
  }
}

watch(() => session.session, (account) => {
  conversationVersion++;
  conversations.value = [];
  sentConversation.value = undefined;
  messagingUserId.value = "";
  if (account) messaging.connect();
}, { immediate: true });
watch(messaging.connected, (online) => {
  if (online) void loadConversations();
});
watch(() => profile.value?.id, () => {
  conversations.value = [];
  void loadConversations();
});
messaging.socket.on("message:new", () => void loadConversations());

watch([() => profile.value?.id, missionsPage], async ([id, page], _, onCleanup) => {
  missions.value = undefined;
  missionsError.value = "";
  if (!id) return;
  const request = new AbortController();
  onCleanup(() => request.abort());
  try {
    const data = await fetchPublicStudents<PublicMissionPage>(`/${id}/missions?page=${page}`, request.signal);
    if (!request.signal.aborted) missions.value = data;
  } catch {
    if (!request.signal.aborted) missionsError.value = "Impossible de charger les missions publiées.";
  }
});

watch(() => route.params.id, async (id, _, onCleanup) => {
  const request = new AbortController();
  onCleanup(() => request.abort());
  profile.value = undefined;
  error.value = "";
  if (typeof id !== "string" || !/^\d+$/.test(id)) {
    profile.value = null;
    return;
  }
  try {
    const data = await fetchPublicStudents<PublicStudent>("/" + id, request.signal);
    if (!request.signal.aborted) profile.value = data;
  } catch {
    if (!request.signal.aborted) error.value = "Impossible de charger ce profil.";
  }
}, { immediate: true });

const rate = computed(() => profile.value && formatHourlyRate(profile.value.hourlyRate));
const studyDetails = computed(() => profile.value ? [
  { label: "Établissement", value: profile.value.university },
  { label: "Filière", value: profile.value.studyField },
  { label: "Niveau", value: profile.value.studyLevel },
].filter(({ value }) => value) : []);

function yesNo(value: boolean | null) {
  return value == null ? null : value ? "Oui" : "Non";
}

const mobilityDetails = computed(() => {
  const student = profile.value;
  if (!student) return [];
  return [
    { label: "Rayon de déplacement", value: student.travelRadiusKm == null ? null : `${student.travelRadiusKm} km` },
    { label: "Permis de conduire", value: yesNo(student.hasDrivingLicense) },
    { label: "Véhicule", value: yesNo(student.hasVehicle) },
  ].filter(({ value }) => value !== null);
});
</script>

<template>
  <main class="min-h-screen bg-violet-50/60 px-5 py-8 text-slate-950 sm:py-12">
    <div class="mx-auto grid max-w-5xl gap-6">
      <RouterLink
        class="inline-flex w-fit items-center gap-2 rounded-sm text-sm font-semibold text-violet-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4"
        :to="sourceConversation
          ? { name: Routes.MESSAGES.name, query: { conversation: sourceConversation } }
          : { name: Routes.STUDENTS.name, query: { page: route.query.page } }"
      >
        <PhArrowLeft class="size-4 shrink-0" aria-hidden="true" />
        {{ sourceConversation ? "Retour à la conversation" : "Tous les profils étudiants" }}
      </RouterLink>

      <template v-if="profile">
        <header class="overflow-hidden rounded-3xl border border-violet-200 bg-white shadow-sm">
          <div class="h-24 bg-linear-to-r from-violet-300 via-violet-200 to-fuchsia-100 sm:h-28"></div>
          <div class="relative flex flex-wrap items-end justify-between gap-5 px-6 pb-6 sm:px-8 sm:pb-8">
            <div class="-mt-10 grid min-w-0 gap-4">
              <PublicStudentAvatar
                class="size-20 text-2xl ring-4 ring-white sm:size-24"
                :name="profile.name"
                :url="profile.avatarUrl"
              />
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h1 class="min-w-0 break-words text-3xl font-bold tracking-tight sm:text-4xl">
                    {{ profile.name || "Profil étudiant" }}
                  </h1>
                  <VerifiedProfileBadge v-if="profile.verified" />
                </div>
                <p v-if="profile.city" class="mt-1 text-slate-600">{{ profile.city }}</p>
                <div v-if="averageRating !== null" class="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span class="inline-flex gap-0.5 text-amber-600" aria-hidden="true">
                    <span v-for="star in 5" :key="star" class="relative">
                      <PhStar class="size-4" />
                      <PhStar
                        weight="fill" class="absolute inset-0 size-4"
                        :style="{ clipPath: `inset(0 ${100 * (1 - Math.min(1, Math.max(0, averageRating - star + 1)))}% 0 0)` }"
                      />
                    </span>
                  </span>
                  <span class="font-semibold">{{ ratingFormat.format(averageRating) }} sur 5</span>
                  <span>({{ profile.reviewSummary.count }} avis)</span>
                </div>
              </div>
            </div>
            <div v-if="profile.isAvailable !== null || rate" class="flex flex-wrap items-center gap-3">
              <span
                v-if="profile.isAvailable !== null"
                class="rounded-full px-3 py-1 text-sm font-semibold"
                :class="profile.isAvailable ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700'"
              >{{ profile.isAvailable ? "Disponible" : "Indisponible" }}</span>
              <span v-if="rate" class="text-xl font-bold tabular-nums text-violet-900">{{ rate }}</span>
            </div>
          </div>
          <div v-if="fullMissionList || session.session" class="flex flex-wrap justify-end gap-2 px-6 pb-6 sm:px-8">
            <RouterLink
              v-if="ownProfile" :to="{ name: Routes.PROFILE.name }"
              class="inline-flex items-center rounded-md border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50 focus-visible:outline-2"
            >Modifier mon profil</RouterLink>
            <RouterLink
              v-if="fullMissionList" :to="{ query: { ...route.query, vue: undefined, missionsPage: undefined } }"
              class="inline-flex items-center gap-2 rounded-md border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50 focus-visible:outline-2"
            ><PhInfo class="size-4 shrink-0" aria-hidden="true" /> À propos</RouterLink>
            <RouterLink
              v-if="session.session && !ownProfile && conversationLink" :to="{ name: Routes.MESSAGES.name, query: { conversation: conversationLink } }"
              class="inline-flex items-center gap-2 rounded-md bg-violet-700 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
            ><PhChatsCircle class="size-4 shrink-0" aria-hidden="true" /> Conversation</RouterLink>
            <MissionContact
              v-if="session.session && !ownProfile" :key="profile.id"
              share :recipient-id="profile.id" :recipient-name="profile.name" :recipient-avatar-url="profile.avatarUrl" @started="missionSent"
            />
          </div>
        </header>

        <section class="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 class="text-xl font-bold">{{ fullMissionList ? "Toutes les missions proposées" : "Dernières missions proposées" }}</h2>
          <Message v-if="missionsError" severity="error">{{ missionsError }}</Message>
          <p v-else-if="missions === undefined" role="status" class="text-sm text-slate-600">Chargement des missions…</p>
          <p v-else-if="!missions?.totalRecords" class="text-sm text-slate-600">Aucune mission publiée.</p>
          <template v-else>
            <ul class="grid gap-3">
              <li v-for="mission in visibleMissions" :key="mission.id" class="grid gap-2 rounded-xl border border-slate-200 p-4">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 class="font-bold wrap-anywhere">
                    <RouterLink :to="{ name: Routes.MISSION_DETAILS.name, params: { id: mission.id } }" class="text-violet-800 hover:underline">
                      {{ mission.title }}
                    </RouterLink>
                  </h3>
                  <span class="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900">{{ euro.format(Number(mission.price)) }}</span>
                </div>
                <MissionCategoryLabel :category-id="mission.categoryId" />
                <MissionSchedule :location="mission.location" :datetime="mission.datetime" />
                <p class="whitespace-pre-wrap wrap-anywhere text-sm text-slate-700">{{ mission.description }}</p>
                <div class="flex flex-wrap items-center justify-end gap-2">
                  <template v-if="session.session && !ownProfile">
                    <MissionContact
                      :mission="mission" :recipient-id="profile.id" :recipient-name="profile.name"
                      :recipient-avatar-url="profile.avatarUrl"
                      :conversation-id="conversationForMission(mission.id)" @started="missionSent($event, mission.id)"
                    />
                    <Badge
                      v-if="applicationBadge(mission.id)" :value="applicationBadge(mission.id)?.label"
                      :severity="applicationBadge(mission.id)?.tone"
                    />
                    <Button v-else label="Postuler" size="small" :loading="applying.has(mission.id)" @click="apply(mission.id)">
                      <template #icon><PhPaperPlaneRight class="size-4 shrink-0" aria-hidden="true" /></template>
                    </Button>
                  </template>
                  <RouterLink
                    v-else
                    :to="ownProfile
                      ? { name: Routes.MY_MISSIONS.name, query: { mission: mission.id } }
                      : { name: Routes.LOGIN.name, query: { redirect: Routes.MISSION_DETAILS.name, mission: mission.id } }"
                    class="rounded-md border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50 focus-visible:outline-2"
                  >{{ ownProfile ? "Gérer la mission" : "Se connecter pour postuler" }}</RouterLink>
                </div>
                <Message v-if="applicationErrors.has(mission.id)" severity="error">{{ applicationErrors.get(mission.id) }}</Message>
              </li>
            </ul>
            <RoutePaginator v-if="fullMissionList" :page="missionsPage" :page-size="missions.pageSize" :total-records="missions.totalRecords" query-key="missionsPage" />
            <RouterLink
              v-else-if="missions.totalRecords > 3" :to="{ query: { ...route.query, vue: 'missions', missionsPage: undefined } }"
              class="inline-flex w-fit items-center gap-2 rounded-md bg-violet-700 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2"
            >Voir toutes les missions <PhArrowRight class="size-4 shrink-0" aria-hidden="true" /></RouterLink>
          </template>
        </section>

        <div
          v-if="!fullMissionList"
          class="grid items-start gap-5"
          :class="{ 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]': studyDetails.length || mobilityDetails.length }"
        >
          <div class="grid min-w-0 gap-5">
            <section v-if="profile.bio || profile.experience" class="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6">
              <div v-if="profile.bio">
                <h2 class="mb-2 text-xl font-bold">À propos</h2>
                <p class="whitespace-pre-wrap break-words leading-relaxed text-slate-700">{{ profile.bio }}</p>
              </div>
              <div v-if="profile.experience">
                <h2 class="mb-2 text-xl font-bold">Expérience</h2>
                <p class="whitespace-pre-wrap break-words leading-relaxed text-slate-700">{{ profile.experience }}</p>
              </div>
            </section>
            <section v-if="profile.skills.length" class="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6">
              <h2 class="text-xl font-bold">Compétences</h2>
              <ul class="flex flex-wrap gap-2">
                <li v-for="skill in profile.skills" :key="skill.id" class="max-w-full">
                  <Chip :label="skill.name" class="break-words" />
                </li>
              </ul>
            </section>
            <AvailabilitySummary :slots="profile.availability" />
            <ReviewsSection :reviews="reviews">
              <Message v-if="reviewsError" severity="error">Impossible de charger les avis suivants.</Message>
              <Button
                v-if="reviewsCursor" label="Charger plus d’avis" size="small" outlined class="justify-self-start"
                :loading="reviewsLoading" @click="loadMoreReviews"
              />
            </ReviewsSection>
          </div>

          <div v-if="studyDetails.length || mobilityDetails.length" class="grid min-w-0 gap-5">
            <section v-if="studyDetails.length" class="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6">
              <h2 class="text-xl font-bold">Études</h2>
              <dl class="grid gap-3">
                <ProfileField v-for="field in studyDetails" :key="field.label" v-bind="field" />
              </dl>
            </section>
            <section v-if="mobilityDetails.length" class="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6">
              <h2 class="text-xl font-bold">Mobilité</h2>
              <dl class="grid gap-3">
                <ProfileField v-for="field in mobilityDetails" :key="field.label" v-bind="field" />
              </dl>
            </section>
          </div>
        </div>
      </template>
      <Message v-else-if="error" severity="error">{{ error }}</Message>
      <div v-else-if="profile === null" class="rounded-2xl border border-slate-200 bg-white p-8">
        <h1 class="text-2xl font-bold">Profil introuvable</h1>
        <p class="mt-2 text-slate-600">Ce profil étudiant est indisponible.</p>
      </div>
      <p v-else role="status">Chargement du profil…</p>
    </div>
  </main>
</template>
