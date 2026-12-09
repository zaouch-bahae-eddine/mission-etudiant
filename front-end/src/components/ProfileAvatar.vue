<script setup lang="ts">
import { PhCamera, PhTrash } from "@phosphor-icons/vue";
import { computed, ref, watch } from "vue";
import Button from "primevue/button";
import Message from "primevue/message";

const props = defineProps<{
  url: string | null;
  firstName: string;
  lastName: string;
  saving: boolean;
  error: string;
}>();
const emit = defineEmits<{ change: [file: File | null] }>();
const fileInput = ref<HTMLInputElement>();
const imageFailed = ref(false);
const validationError = ref("");
const initials = computed(() =>
  [props.firstName, props.lastName].map((name) => Array.from(name.trim())[0] ?? "").join("").toUpperCase(),
);

watch(() => props.url, () => { imageFailed.value = false; });

function selectFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024) {
    validationError.value = "Choisissez une image JPEG ou PNG de 5 Mo maximum.";
    return;
  }
  validationError.value = "";
  emit("change", file);
}

function removeAvatar() {
  validationError.value = "";
  emit("change", null);
}
</script>

<template>
  <div class="grid gap-3">
    <div class="flex flex-wrap items-center gap-4">
      <img
        v-if="url && !imageFailed"
        :src="url"
        alt="Photo de profil"
        class="size-20 rounded-full object-cover"
        @error="imageFailed = true"
      />
      <span
        v-else
        aria-hidden="true"
        class="grid size-20 place-items-center rounded-full bg-violet-100 text-xl font-bold text-violet-800"
      >{{ initials || "?" }}</span>
      <div class="grid gap-2">
        <div class="flex flex-wrap gap-2">
          <input ref="fileInput" type="file" accept="image/jpeg,image/png" hidden @change="selectFile" />
          <Button
            type="button"
            :label="url ? 'Changer la photo' : 'Ajouter une photo'"
            :disabled="saving"
            size="small"
            outlined
            @click="fileInput?.click()"
          >
            <template #icon><PhCamera class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
          <Button
            v-if="url"
            type="button"
            label="Supprimer la photo"
            :disabled="saving"
            size="small"
            severity="secondary"
            text
            @click="removeAvatar"
          >
            <template #icon><PhTrash class="size-4 shrink-0" aria-hidden="true" /></template>
          </Button>
        </div>
        <p v-if="saving" role="status" class="text-sm text-slate-600">Mise à jour de la photo…</p>
        <p v-else class="text-sm text-slate-600">JPEG ou PNG, 5 Mo maximum.</p>
      </div>
    </div>
    <Message v-if="validationError || error" severity="error">{{ validationError || error }}</Message>
  </div>
</template>
