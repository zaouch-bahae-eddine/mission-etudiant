<script setup lang="ts">
import PageHeader from "./components/PageHeader.vue";
import profileMascot from "./assets/Mascotte-devant-miroir.png";
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { storeToRefs } from "pinia";
import Card from "primevue/card";
import Message from "primevue/message";
import Toast from "primevue/toast";
import { useToast } from "primevue/usetoast";
import { availabilityEndpoint, type AvailabilitySlot } from "./availability";
import AccountInfoForm, { type AccountInfo } from "./components/AccountInfoForm.vue";
import AvailabilitySummary from "./components/AvailabilitySummary.vue";
import ProfileAvatar from "./components/ProfileAvatar.vue";
import ProfileField from "./components/ProfileField.vue";
import StudentProfileDetails, { type StudentProfile } from "./components/StudentProfileDetails.vue";
import StudentSkills, { type SkillSelection } from "./components/StudentSkills.vue";
import VerifiedProfileBadge from "./components/VerifiedProfileBadge.vue";
import type { StudentProfileUpdate } from "./components/StudentProfileForm.vue";
import StudentVerificationPage from "./StudentVerificationPage.vue";
import { studentProfilePath, useAccountStore } from "./stores/account";
import { useSessionStore } from "./stores/session";
import { Routes, verificationAnchor } from "./router";

const sessionStore = useSessionStore();
const toast = useToast();
const { profile, error, studentProfile, studentVerification, studentProfileError } = storeToRefs(useAccountStore());
const route = useRoute();
watch([() => route.hash, studentVerification, profile], ([hash, status]) => {
  if (hash === verificationAnchor && status !== undefined && status !== "VERIFIED") {
    document.getElementById(verificationAnchor.slice(1))?.scrollIntoView();
  }
}, { flush: "post", immediate: true });
const savingAccount = ref(false);
const accountError = ref("");
const savingAvatar = ref(false);
const avatarError = ref("");
const availabilitySlots = ref<AvailabilitySlot[]>();
const availabilityError = ref("");
const skillSelection = ref<SkillSelection>();
const skillError = ref("");
const savingSkill = ref(false);
const saving = ref(false);
const saveError = ref("");
const request = new AbortController();

const skillsPath = "api/students/me/skills";

async function requestProfile<T>(path: string, options?: RequestInit): Promise<T | null | undefined> {
  const session = sessionStore.session;
  if (!session) return;

  const response = await sessionStore.fetchAuthenticated(path, {
    ...options,
    signal: request.signal,
  });
  if (!response || request.signal.aborted || response.status === 401) return;
  if (!response.ok) throw new Error();
  const data: T | null = response.status === 204 ? null : await response.json();
  if (sessionStore.session === session && !request.signal.aborted) return data;
}

onMounted(() => {
  void requestProfile<SkillSelection>(`${skillsPath}/catalog`).then((data) => {
    if (data) skillSelection.value = data;
  }).catch(() => {
    if (!request.signal.aborted) skillError.value = "Impossible de charger les compétences.";
  });

  void requestProfile<AvailabilitySlot[]>(availabilityEndpoint).then((data) => {
    if (data) availabilitySlots.value = data;
  }).catch(() => {
    if (!request.signal.aborted) availabilityError.value = "Impossible de charger tes disponibilités.";
  });
});

onUnmounted(() => request.abort());

async function saveAccountInfo(update: AccountInfo) {
  const account = profile.value;
  if (!account || savingAccount.value) return;
  savingAccount.value = true;
  accountError.value = "";

  try {
    const data = await requestProfile<AccountInfo & { email: string }>("api/users/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    });
    if (data) {
      Object.assign(account, data);
      toast.add({ severity: "success", summary: "Informations personnelles enregistrées.", life: 3500 });
    }
  } catch {
    if (!request.signal.aborted) accountError.value = "Impossible d’enregistrer les informations personnelles.";
  } finally {
    savingAccount.value = false;
  }
}

async function saveStudentProfile(update: StudentProfileUpdate) {
  if (saving.value) return;
  saving.value = true;
  saveError.value = "";

  try {
    const data = await requestProfile<{ profile: StudentProfile }>(studentProfilePath, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    });
    if (data) {
      studentProfile.value = data.profile;
      toast.add({ severity: "success", summary: "Profil étudiant enregistré.", life: 3500 });
    }
  } catch {
    if (!request.signal.aborted) saveError.value = "Impossible d’enregistrer le profil étudiant.";
  } finally {
    saving.value = false;
  }
}

async function updateAvatar(file: File | null) {
  const account = profile.value;
  if (!account || savingAvatar.value) return;
  savingAvatar.value = true;
  avatarError.value = "";

  try {
    const body = file ? new FormData() : undefined;
    if (file) body?.append("file", file);
    const data = await requestProfile<{ avatarUrl: string }>("api/users/me/avatar", {
      method: file ? "PUT" : "DELETE",
      body,
    });
    if (data !== undefined) account.avatarUrl = data?.avatarUrl ?? null;
  } catch {
    if (!request.signal.aborted) {
      avatarError.value = file
        ? "Impossible d’enregistrer la photo de profil."
        : "Impossible de supprimer la photo de profil.";
    }
  } finally {
    savingAvatar.value = false;
  }
}

async function toggleSkill(id: number) {
  const selection = skillSelection.value;
  if (!selection || savingSkill.value) return;
  savingSkill.value = true;
  skillError.value = "";

  try {
    const selected = selection.selectedIds.includes(id);
    const result = await requestProfile(`${skillsPath}/${id}`, { method: selected ? "DELETE" : "PUT" });
    if (result !== null) return;
    selection.selectedIds = selected
      ? selection.selectedIds.filter((selectedId) => selectedId !== id)
      : [...selection.selectedIds, id];
    toast.add({
      severity: "success",
      summary: selected ? "Compétence retirée." : "Compétence sélectionnée.",
      life: 3500,
    });
  } catch {
    if (!request.signal.aborted) skillError.value = "Impossible de modifier la sélection.";
  } finally {
    savingSkill.value = false;
  }
}

</script>

<template>
  <main class="min-h-screen bg-violet-50 px-5 py-10 text-slate-900 sm:py-16">
    <Toast :breakpoints="{ '480px': { width: 'calc(100vw - 2rem)', right: '1rem' } }" />
    <div class="mx-auto grid max-w-2xl gap-6">
      <PageHeader title="Mon profil" :illustration="{ src: profileMascot, width: 1448, height: 1086 }">
        <template #title>
          <span class="flex flex-wrap items-center gap-2">
            Mon profil
            <VerifiedProfileBadge v-if="studentVerification === 'VERIFIED'" />
          </span>
        </template>
      </PageHeader>
      <Card>
        <template #content>
          <div v-if="profile" class="grid gap-5">
            <RouterLink
              v-if="studentProfile"
              :to="{ name: Routes.PUBLIC_STUDENT.name, params: { id: profile.id } }"
              class="inline-flex w-fit items-center justify-self-end rounded-md border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50 focus-visible:outline-2"
            >Mode visiteur</RouterLink>
            <ProfileAvatar
              :url="profile.avatarUrl"
              :first-name="profile.firstName"
              :last-name="profile.lastName"
              :saving="savingAvatar"
              :error="avatarError"
              @change="updateAvatar"
            />
            <dl class="grid gap-3">
              <ProfileField label="Nom complet" :value="`${profile.firstName} ${profile.lastName}`" />
              <ProfileField label="Adresse e-mail" :value="profile.email" />
            </dl>
          </div>
          <Message v-else-if="error" severity="error">{{ error }}</Message>
          <p v-else role="status">Chargement du profil…</p>
        </template>
      </Card>

      <AccountInfoForm
        v-if="profile"
        :account="profile"
        :saving="savingAccount"
        :error="accountError"
        @save="saveAccountInfo"
      />
      <StudentProfileDetails
        :profile="studentProfile"
        :error="studentProfileError"
        :saving="saving"
        :save-error="saveError"
        @save="saveStudentProfile"
      />
      <AvailabilitySummary :slots="availabilitySlots" :error="availabilityError" edit />
      <StudentVerificationPage
        v-if="sessionStore.session && studentVerification !== undefined && studentVerification !== 'VERIFIED'"
        :id="verificationAnchor.slice(1)"
        class="scroll-mt-20"
        embedded
        :status="studentVerification"
        @submitted="studentVerification = $event"
      />
      <StudentSkills
        :selection="skillSelection"
        :has-profile="!!studentProfile"
        :saving="savingSkill"
        :error="skillError"
        @toggle="toggleSkill"
      />
    </div>
  </main>
</template>
