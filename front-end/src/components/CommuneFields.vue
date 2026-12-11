<script setup lang="ts">
import { onBeforeUnmount, ref, useId, watch } from "vue";
import AutoComplete from "primevue/autocomplete";
import InputText from "primevue/inputtext";
import Select from "primevue/select";

type Commune = {
  code: string;
  nom: string;
  codeDepartement?: string;
  codesPostaux?: string[];
};

const props = defineProps<{ disabled?: boolean; filterMode?: boolean }>();
const id = useId();
const city = defineModel<string>("city", { required: true });
const postalCode = defineModel<string>("postalCode", { required: true });
const suggestions = ref<Commune[]>([]);
const postalCodes = ref<string[]>([]);
const searchError = ref(false);
const searching = ref(false);
const incompletePostalCode = ref(false);
const communesForPostalCode = ref<Commune[]>([]);
const searchingPostalCode = ref(false);
const postalLookupError = ref(false);
let lookup: AbortController | undefined;
let postalLookup: AbortController | undefined;

async function findCommunes(query: string, signal: AbortSignal) {
  const isPostalCode = /^\d{5}$/.test(query);
  const params = new URLSearchParams({
    [isPostalCode ? "codePostal" : "nom"]: query,
    fields: "nom,code,codeDepartement,codesPostaux",
  });
  if (!isPostalCode) {
    params.set("limit", "12");
    params.set("boost", "population");
  }
  const response = await fetch(`https://geo.api.gouv.fr/communes?${params}`, { signal });
  if (!response.ok) throw new Error();
  return response.json() as Promise<Commune[]>;
}

let inputCity: string | undefined;
watch(() => city.value, (value, _, onCleanup) => {
  const typed = value === inputCity;
  inputCity = undefined;
  if (!props.filterMode || typed) return;
  postalCodes.value = [];
  if (value.trim().length < 2) return;
  const request = new AbortController();
  onCleanup(() => request.abort());
  const normalize = (name: string) => name.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  void findCommunes(value.trim(), request.signal).then((communes) => {
    if (request.signal.aborted) return;
    const matches = communes.filter((commune) => normalize(commune.nom) === normalize(value));
    const chosen = matches.find((commune) => commune.codesPostaux?.includes(postalCode.value));
    if (postalCode.value && !chosen) return;
    postalCodes.value = [...new Set((chosen ? [chosen] : matches).flatMap(({ codesPostaux }) => codesPostaux ?? []))];
  }).catch(() => undefined);
}, { immediate: true });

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
  try {
    const communes = await findCommunes(query, request.signal);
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
  clearPostalLookup();
  lookup?.abort();
  lookup = undefined;
  searchError.value = false;
  searching.value = false;
  incompletePostalCode.value = false;
  if (!value || typeof value === "string") {
    if (props.filterMode || postalCodes.value.includes(postalCode.value)) postalCode.value = "";
    inputCity = value ?? "";
    city.value = inputCity;
    postalCodes.value = [];
    suggestions.value = [];
    return;
  }

  const query = city.value.trim();
  inputCity = value.nom;
  city.value = inputCity;
  postalCodes.value = value.codesPostaux ?? [];
  if (!props.filterMode && postalCodes.value.length === 1) {
    postalCode.value = postalCodes.value[0] ?? "";
  } else if (postalCodes.value.includes(query)) {
    postalCode.value = query;
  } else if (!postalCodes.value.includes(postalCode.value)) {
    postalCode.value = "";
  }
}

function clearPostalLookup() {
  postalLookup?.abort();
  postalLookup = undefined;
  searchingPostalCode.value = false;
  postalLookupError.value = false;
  communesForPostalCode.value = [];
}

async function updatePostalCode(value: string | undefined) {
  clearPostalLookup();
  const code = value?.trim() ?? "";
  postalCode.value = code;
  if (!/^\d{5}$/.test(code)) return;
  if (city.value) {
    lookup?.abort();
    inputCity = "";
    city.value = "";
    suggestions.value = [];
  }

  const request = new AbortController();
  postalLookup = request;
  searchingPostalCode.value = true;
  try {
    const communes = await findCommunes(code, request.signal);
    if (request.signal.aborted || postalCode.value !== code) return;
    const [commune] = communes;
    if (communes.length === 1 && commune) {
      updateCity(commune);
    } else {
      communesForPostalCode.value = communes;
    }
  } catch {
    if (!request.signal.aborted && postalCode.value === code) postalLookupError.value = true;
  } finally {
    if (postalLookup === request) searchingPostalCode.value = false;
  }
}

watch(postalCode, (value) => {
  if (!value) clearPostalLookup();
});
onBeforeUnmount(() => {
  lookup?.abort();
  postalLookup?.abort();
});
</script>

<template>
  <div class="grid min-w-0 content-start gap-1">
    <label :for="`${id}-city`" class="text-sm font-semibold">Ville</label>
    <Select
      v-if="filterMode && communesForPostalCode.length > 1"
      :input-id="`${id}-city`" :options="communesForPostalCode" option-label="nom" data-key="code"
      placeholder="Choisis la commune" fluid class="min-w-0"
      :disabled="disabled" @update:model-value="updateCity"
    />
    <AutoComplete
      v-else
      :input-id="`${id}-city`"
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
  <div v-if="filterMode" class="grid min-w-0 content-start gap-1">
    <label :for="`${id}-postal`" class="text-sm font-semibold">Code postal</label>
    <Select
      v-if="postalCodes.length"
      :input-id="`${id}-postal`" :model-value="postalCode || null" :options="postalCodes"
      placeholder="Tous les codes postaux" show-clear fluid :disabled="disabled"
      @update:model-value="postalCode = $event ?? ''"
    />
    <InputText
      v-else :id="`${id}-postal`" :model-value="postalCode" inputmode="numeric" maxlength="5"
      pattern="[0-9]{5}" placeholder="Ex. 44000" fluid :disabled="disabled"
      @update:model-value="updatePostalCode"
    />
    <p v-if="searchingPostalCode" role="status" class="text-sm text-slate-600">Recherche de la commune…</p>
    <p v-else-if="postalLookupError" role="status" class="text-sm text-slate-600">Recherche indisponible. Tu peux garder le code postal seul.</p>
  </div>
  <label v-else class="grid content-start gap-1">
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
