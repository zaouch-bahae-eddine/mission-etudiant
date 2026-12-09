<script setup lang="ts">
import { PhFloppyDisk } from "@phosphor-icons/vue";
import Button from "primevue/button";
import { reactive } from "vue";
import type { StudentProfile } from "./StudentProfileDetails.vue";

export type StudentProfileUpdate = Pick<
  StudentProfile,
  "bio" | "university" | "studentField" | "studentLevel" | "hasDrivingLicense" |
  "hasVehicle" | "travel_radius_km" | "experience" | "isAvailable"
> & { hourly_rate: number | null };

const props = defineProps<{ profile: StudentProfile | null; saving: boolean }>();
const emit = defineEmits<{ save: [data: StudentProfileUpdate] }>();
const profile = props.profile;

const draft = reactive({
  bio: profile?.bio ?? "",
  university: profile?.university ?? "",
  studentField: profile?.studentField ?? "",
  studentLevel: profile?.studentLevel ?? "",
  hasDrivingLicense: profile?.hasDrivingLicense ?? null,
  hasVehicle: profile?.hasVehicle ?? null,
  travelRadius: profile?.travel_radius_km ?? "",
  hourlyRate: profile?.hourly_rate ?? "",
  experience: profile?.experience ?? "",
  isAvailable: profile ? profile.isAvailable : true,
});

const inputClass = "w-full rounded-md border border-slate-400 bg-white px-3 py-2";
const studyLevels = [
  "Bac +1",
  "Bac +2",
  "Bac +3",
  "Bac +4",
  "Bac +5",
  "Bac +6",
  "Bac +7",
  "Bac +8 et plus",
];
const previousStudyLevel = profile?.studentLevel;
if (previousStudyLevel && !studyLevels.includes(previousStudyLevel)) {
  studyLevels.push(previousStudyLevel);
}

function submit() {
  if (props.saving) return;
  emit("save", {
    bio: draft.bio.trim() || null,
    university: draft.university.trim() || null,
    studentField: draft.studentField.trim() || null,
    studentLevel: draft.studentLevel || null,
    hasDrivingLicense: draft.hasDrivingLicense,
    hasVehicle: draft.hasVehicle,
    travel_radius_km: draft.travelRadius === "" ? null : Number(draft.travelRadius),
    hourly_rate: draft.hourlyRate === "" ? null : Number(draft.hourlyRate),
    experience: draft.experience.trim() || null,
    isAvailable: draft.isAvailable,
  });
}
</script>

<template>
  <form @submit.prevent="submit">
    <fieldset :disabled="saving" class="grid gap-4 sm:grid-cols-2">
      <label class="grid gap-1 sm:col-span-2">
        <span class="text-sm font-semibold">Biographie</span>
        <textarea v-model="draft.bio" :class="inputClass" rows="3" />
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-semibold">Université</span>
        <input v-model="draft.university" :class="inputClass" maxlength="255" />
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-semibold">Filière</span>
        <input v-model="draft.studentField" :class="inputClass" maxlength="255" />
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-semibold">Niveau d’études</span>
        <select v-model="draft.studentLevel" :class="inputClass">
          <option value="">Non renseigné</option>
          <option v-for="level in studyLevels" :key="level" :value="level">{{ level }}</option>
        </select>
      </label>
      <label v-for="field in ([
        ['isAvailable', 'Disponible'],
        ['hasDrivingLicense', 'Permis de conduire'],
        ['hasVehicle', 'Véhicule'],
      ] as const)" :key="field[0]" class="grid gap-1">
        <span class="text-sm font-semibold">{{ field[1] }}</span>
        <select v-model="draft[field[0]]" :class="inputClass">
          <option :value="null">Non renseigné</option>
          <option :value="true">Oui</option>
          <option :value="false">Non</option>
        </select>
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-semibold">Rayon de déplacement (km)</span>
        <input
          v-model="draft.travelRadius" :class="inputClass" type="number"
          min="0" max="2147483647" step="1"
        />
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-semibold">Tarif horaire (€)</span>
        <input
          v-model="draft.hourlyRate" :class="inputClass" type="number"
          min="0" max="99999999.99" step="0.01"
        />
      </label>
      <label class="grid gap-1 sm:col-span-2">
        <span class="text-sm font-semibold">Expérience</span>
        <textarea v-model="draft.experience" :class="inputClass" rows="3" />
      </label>
      <div class="sm:col-span-2">
        <Button type="submit" :loading="saving" :label="profile ? 'Enregistrer' : 'Créer le profil'">
          <template #icon><PhFloppyDisk class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>
    </fieldset>
  </form>
</template>
