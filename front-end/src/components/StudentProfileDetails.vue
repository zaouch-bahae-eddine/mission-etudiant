<script setup lang="ts">
import Card from "primevue/card";
import Message from "primevue/message";
import ProfileField from "./ProfileField.vue";
import StudentProfileForm, { type StudentProfileUpdate } from "./StudentProfileForm.vue";

export type StudentProfile = {
  userId: number;
  bio: string | null;
  university: string | null;
  studentField: string | null;
  studentLevel: string | null;
  hasDrivingLicense: boolean | null;
  hasVehicle: boolean | null;
  travel_radius_km: number | null;
  hourly_rate: number | string | null;
  experience: string | null;
  isAvailable: boolean | null;
  studentVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

defineProps<{
  profile: StudentProfile | null | undefined;
  error: string;
  saving: boolean;
  saveError: string;
}>();
const emit = defineEmits<{ save: [data: StudentProfileUpdate] }>();

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" });

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date);
}
</script>

<template>
  <Card>
    <template #title><h2 class="text-xl font-bold">Profil étudiant</h2></template>
    <template #content>
      <Message v-if="error" severity="error">{{ error }}</Message>
      <div v-else-if="profile !== undefined" class="grid gap-5">
        <dl v-if="profile" class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <ProfileField label="Identifiant utilisateur" :value="profile.userId" />
          <ProfileField label="Date de vérification étudiante" :value="formatDate(profile.studentVerifiedAt)" />
          <ProfileField label="Date de création" :value="formatDate(profile.createdAt)" />
          <ProfileField label="Dernière mise à jour" :value="formatDate(profile.updatedAt)" />
        </dl>
        <StudentProfileForm
          :key="profile?.updatedAt"
          :profile="profile"
          :saving="saving"
          @save="emit('save', $event)"
        />
        <Message v-if="saveError" severity="error">{{ saveError }}</Message>
      </div>
      <p v-else role="status">Chargement du profil étudiant…</p>
    </template>
  </Card>
</template>
