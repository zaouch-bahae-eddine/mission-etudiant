<script setup lang="ts">
import { PhFloppyDisk } from "@phosphor-icons/vue";
import { reactive } from "vue";
import Button from "primevue/button";
import Card from "primevue/card";
import Message from "primevue/message";
import CommuneFields from "./CommuneFields.vue";

export type AccountInfo = {
  firstName: string;
  lastName: string;
  phone: string | null;
  city: string | null;
  postalCode: string | null;
};

const props = defineProps<{ account: AccountInfo; saving: boolean; error: string }>();
const emit = defineEmits<{ save: [data: AccountInfo] }>();
const draft = reactive({
  firstName: props.account.firstName ?? "",
  lastName: props.account.lastName ?? "",
  phone: props.account.phone ?? "",
  city: props.account.city ?? "",
  postalCode: props.account.postalCode ?? "",
});

const fields: {
  key: keyof AccountInfo;
  label: string;
  autocomplete: string;
  type?: string;
  max: number;
  required?: boolean;
}[] = [
  { key: "firstName", label: "Prénom", autocomplete: "given-name", max: 100, required: true },
  { key: "lastName", label: "Nom", autocomplete: "family-name", max: 100, required: true },
  { key: "phone", label: "Téléphone", autocomplete: "tel", type: "tel", max: 13 },
];

function submit() {
  if (props.saving) return;
  emit("save", {
    firstName: draft.firstName,
    lastName: draft.lastName,
    phone: draft.phone || null,
    city: draft.city.trim() || null,
    postalCode: draft.postalCode || null,
  });
}
</script>

<template>
  <Card>
    <template #title><h2 class="text-xl font-bold">Informations personnelles</h2></template>
    <template #content>
      <form class="grid gap-4" @submit.prevent="submit">
        <fieldset :disabled="saving" class="grid gap-4 sm:grid-cols-2">
          <label v-for="field in fields" :key="field.key" class="grid gap-1">
            <span class="text-sm font-semibold">{{ field.label }}</span>
            <input
              v-model.trim="draft[field.key]"
              class="w-full rounded-md border border-slate-400 bg-white px-3 py-2"
              :type="field.type ?? 'text'"
              :autocomplete="field.autocomplete"
              :maxlength="field.max"
              :required="field.required"
            />
          </label>
          <CommuneFields v-model:city="draft.city" v-model:postal-code="draft.postalCode" :disabled="saving" />
          <div class="sm:col-span-2">
            <Button type="submit" :loading="saving" label="Enregistrer mes informations">
              <template #icon><PhFloppyDisk class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
        </fieldset>
        <Message v-if="error" severity="error">{{ error }}</Message>
      </form>
    </template>
  </Card>
</template>
