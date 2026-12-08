<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import Message from "primevue/message";
import PublicStudentAvatar from "./components/PublicStudentAvatar.vue";
import { fetchPublicStudents, formatHourlyRate, type StudentDirectory } from "./publicStudents";
import { Routes } from "./router";

const route = useRoute();
const page = computed(() => {
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 && value <= 1_000_000 ? value : 1;
});
const directory = ref<StudentDirectory>();
const error = ref("");

watch(page, async (currentPage, _, onCleanup) => {
  const request = new AbortController();
  onCleanup(() => request.abort());
  directory.value = undefined;
  error.value = "";
  try {
    const data = await fetchPublicStudents<StudentDirectory>(`?page=${currentPage}`, request.signal);
    if (!request.signal.aborted) directory.value = data ?? { students: [], hasNextPage: false };
  } catch {
    if (!request.signal.aborted) error.value = "Impossible de charger les profils étudiants.";
  }
}, { immediate: true });
</script>

<template>
  <main class="min-h-screen bg-violet-50/60 px-5 py-8 text-slate-950 sm:py-12">
    <div class="mx-auto grid max-w-5xl gap-6">
      <RouterLink class="w-fit rounded-sm text-sm font-semibold text-violet-800 hover:underline" :to="{ name: Routes.HOME.name }">
        ← Retour à l’accueil
      </RouterLink>
      <header class="rounded-3xl border border-violet-200 bg-linear-to-br from-violet-100 to-white p-6 sm:p-9">
        <h1 class="text-3xl font-bold tracking-tight sm:text-4xl">Profils étudiants</h1>
      </header>

      <Message v-if="error" severity="error">{{ error }}</Message>
      <template v-else-if="directory">
        <ul v-if="directory.students.length" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="student in directory.students" :key="student.id" class="min-w-0">
            <RouterLink
              class="group grid h-full gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-violet-300 hover:bg-violet-50/40 focus-visible:outline-2 focus-visible:outline-violet-800"
              :to="{ name: Routes.PUBLIC_STUDENT.name, params: { id: student.id }, query: page > 1 ? { page } : {} }"
            >
              <div class="flex items-center gap-3">
                <PublicStudentAvatar class="size-12" :name="student.name" :url="student.avatarUrl" />
                <div class="min-w-0">
                  <h2 class="break-words font-bold text-slate-950">{{ student.name || "Profil étudiant" }}</h2>
                  <p v-if="student.city" class="break-words text-sm text-slate-600">{{ student.city }}</p>
                </div>
                <span class="ml-auto shrink-0 text-lg text-violet-800" aria-hidden="true">→</span>
              </div>
              <div v-if="student.studyField || student.university || student.hourlyRate !== null" class="grid gap-2 border-t border-slate-100 pt-4 text-sm">
                <p v-if="student.studyField || student.university" class="break-words text-slate-700">
                  {{ [student.studyField, student.university].filter(Boolean).join(" · ") }}
                </p>
                <p v-if="student.hourlyRate !== null" class="font-semibold text-violet-900">{{ formatHourlyRate(student.hourlyRate) }}</p>
              </div>
            </RouterLink>
          </li>
        </ul>
        <p v-else class="rounded-2xl border border-slate-200 bg-white p-6 text-slate-700">Aucun profil étudiant sur cette page.</p>

        <nav v-if="page > 1 || directory.hasNextPage" class="flex flex-wrap items-center justify-between gap-3" aria-label="Pagination">
          <RouterLink v-if="page > 1" class="rounded-md bg-white px-3 py-2 font-semibold text-violet-800 hover:underline" :to="{ query: page > 2 ? { page: page - 1 } : {} }">
            ← Page précédente
          </RouterLink>
          <span class="text-sm text-slate-600">Page {{ page }}</span>
          <RouterLink v-if="directory.hasNextPage" class="rounded-md bg-white px-3 py-2 font-semibold text-violet-800 hover:underline" :to="{ query: { page: page + 1 } }">
            Page suivante →
          </RouterLink>
        </nav>
      </template>
      <p v-else role="status">Chargement des profils…</p>
    </div>
  </main>
</template>
