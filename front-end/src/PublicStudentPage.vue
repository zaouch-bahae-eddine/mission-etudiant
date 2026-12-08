<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import Chip from "primevue/chip";
import Message from "primevue/message";
import AvailabilitySummary from "./components/AvailabilitySummary.vue";
import ProfileField from "./components/ProfileField.vue";
import PublicStudentAvatar from "./components/PublicStudentAvatar.vue";
import VerifiedProfileBadge from "./components/VerifiedProfileBadge.vue";
import { fetchPublicStudents, formatHourlyRate, type PublicStudent } from "./publicStudents";
import { Routes } from "./router";

const route = useRoute();
const profile = ref<PublicStudent | null>();
const error = ref("");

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
        class="w-fit rounded-sm text-sm font-semibold text-violet-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4"
        :to="{ name: Routes.STUDENTS.name, query: { page: route.query.page } }"
      >
        ← Tous les profils étudiants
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
        </header>

        <div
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
