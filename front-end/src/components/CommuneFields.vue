<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import AutoComplete from "primevue/autocomplete";

type Commune = {
  code: string;
  nom: string;
  codeDepartement?: string;
  codesPostaux?: string[];
};

defineProps<{ disabled: boolean }>();
const city = defineModel<string>("city", { required: true });
const postalCode = defineModel<string>("postalCode", { required: true });
const suggestions = ref<Commune[]>([]);
const postalCodes = ref<string[]>([]);
const searchError = ref(false);
const searching = ref(false);
const incompletePostalCode = ref(false);
let lookup: AbortController | undefined;

async function search(query: string) {
  query = query.trim();
  if (query !== city.value.trim()) return;

  lookup?.abort();
  const isPostalCode = /^\d{5}$/.test(query);
  incompletePostalCode.value = /^\d+$/.test(query) && !isPostalCode;
  if (query.length < 2 || incompletePostalCode.value) {
    suggestions.value = [];
    return;
  }

  const request = new AbortController();
  lookup = request;
  searching.value = true;
  const params = new URLSearchParams({
    [isPostalCode ? "codePostal" : "nom"]: query,
    fields: "nom,code,codeDepartement,codesPostaux",
    limit: "12",
  });
  if (!isPostalCode) params.set("boost", "population");

  try {
    const response = await fetch(`https://geo.api.gouv.fr/communes?${params}`, { signal: request.signal });
    if (!response.ok) throw new Error();
    const communes: Commune[] = await response.json();
    if (!request.signal.aborted) suggestions.value = communes;
  } catch {
    if (request.signal.aborted) return;
    searchError.value = true;
    suggestions.value = [];
  } finally {
    if (lookup === request) searching.value = false;
  }
}

function updateCity(value: string | Commune | null) {
  lookup?.abort();
  lookup = undefined;
  searchError.value = false;
  searching.value = false;
  incompletePostalCode.value = false;
  if (!value || typeof value === "string") {
    if (postalCodes.value.includes(postalCode.value)) postalCode.value = "";
    city.value = value ?? "";
    postalCodes.value = [];
    suggestions.value = [];
    return;
  }

  const query = city.value.trim();
  city.value = value.nom;
  postalCodes.value = value.codesPostaux ?? [];
  if (postalCodes.value.length === 1) {
    postalCode.value = postalCodes.value[0] ?? "";
  } else if (postalCodes.value.includes(query)) {
    postalCode.value = query;
  } else if (!postalCodes.value.includes(postalCode.value)) {
    postalCode.value = "";
  }
}

onBeforeUnmount(() => lookup?.abort());
</script>

<template>
  <div class="grid content-start gap-1">
    <label for="account-city" class="text-sm font-semibold">Ville</label>
    <AutoComplete
      input-id="account-city"
      :model-value="city"
      :suggestions="suggestions"
      :disabled="disabled"
      :delay="250"
      :min-length="2"
      :show-empty-message="true"
      :pt="{ pcInputText: { root: { maxlength: 100 } } }"
      option-label="nom"
      data-key="code"
      placeholder="Nom de commune ou code postal"
      fluid
      @update:model-value="updateCity"
      @complete="search($event.query)"
    >
      <template #option="{ option }">
        <span>{{ option.nom }}</span>
        <span class="ml-2 text-sm text-slate-600">
          {{ option.codeDepartement ? `(${option.codeDepartement})` : '' }}
          {{ option.codesPostaux?.join(', ') }}
        </span>
      </template>
      <template #empty>
        <span v-if="searching">Recherche de communes…</span>
        <span v-else-if="incompletePostalCode">Saisis les 5 chiffres du code postal.</span>
        <span v-else-if="searchError">Recherche indisponible.</span>
        <span v-else>Aucune commune trouvée.</span>
      </template>
    </AutoComplete>
    <p v-if="searchError" role="status" class="text-sm text-slate-600">
      La recherche est indisponible. Tu peux saisir ta ville et ton code postal.
    </p>
  </div>
  <label class="grid content-start gap-1">
    <span class="text-sm font-semibold">Code postal</span>
    <select
      v-if="postalCodes.length > 1"
      v-model="postalCode"
      class="w-full rounded-md border border-slate-400 bg-white px-3 py-2"
      required
    >
      <option value="" disabled>Choisir un code postal</option>
      <option v-for="code in postalCodes" :key="code" :value="code">{{ code }}</option>
    </select>
    <input
      v-else
      v-model.trim="postalCode"
      class="w-full rounded-md border border-slate-400 bg-white px-3 py-2"
      autocomplete="postal-code"
      inputmode="numeric"
      minlength="5"
      maxlength="10"
    />
  </label>
</template>
