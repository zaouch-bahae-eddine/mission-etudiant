<script setup lang="ts">
import { PhFunnel, PhMagnifyingGlass, PhMapPin } from "@phosphor-icons/vue";
import { computed, onMounted, reactive, ref, useId, watch } from "vue";
import Button from "primevue/button";
import InputText from "primevue/inputtext";
import IconField from "primevue/iconfield";
import InputIcon from "primevue/inputicon";
import Select from "primevue/select";
import MultiSelect from "primevue/multiselect";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";
import { loadMissionCategories, missionCategories } from "../missionCategories";
import { missionSortOptions, type MissionFeedFilters } from "../missionFeedFilters";

const props = defineProps<{ filters: MissionFeedFilters }>();
const emit = defineEmits<{ apply: [filters: MissionFeedFilters] }>();
const draft = reactive({ ...props.filters, categories: [...props.filters.categories] });
const id = useId();
const sortOptions = [...missionSortOptions];
const loadingCategories = ref(false);
const categoriesError = ref(false);
const hasFilters = computed(() => !!(draft.q || draft.city || draft.categories.length || draft.sort !== "recent"));

watch(() => props.filters, (filters) => Object.assign(draft, { ...filters, categories: [...filters.categories] }));
onMounted(loadCategories);

async function loadCategories() {
  loadingCategories.value = true;
  categoriesError.value = false;
  try {
    await loadMissionCategories();
  } catch {
    categoriesError.value = true;
  } finally {
    loadingCategories.value = false;
  }
}

function reset() {
  Object.assign(draft, { q: "", city: "", sort: "recent", categories: [] });
  emit("apply", { ...draft });
}
</script>

<template>
  <form
    aria-label="Filtrer les missions"
    class="grid gap-4 rounded-2xl border border-violet-200 bg-white p-4 shadow-sm sm:p-5"
    @submit.prevent="emit('apply', { ...draft })"
  >
    <div class="grid gap-4 sm:grid-cols-3">
      <div class="grid min-w-0 gap-1.5 sm:col-span-2">
        <label :for="`${id}-keywords`" class="text-sm font-semibold text-slate-800">Mots-clés</label>
        <IconField>
          <InputIcon><PhMagnifyingGlass class="size-4" aria-hidden="true" /></InputIcon>
          <InputText :id="`${id}-keywords`" v-model="draft.q" type="search" maxlength="120" placeholder="Rechercher dans les missions" fluid />
        </IconField>
      </div>
      <div class="grid min-w-0 gap-1.5">
        <label :for="`${id}-city`" class="text-sm font-semibold text-slate-800">Ville</label>
        <IconField>
          <InputIcon><PhMapPin class="size-4" aria-hidden="true" /></InputIcon>
          <InputText :id="`${id}-city`" v-model="draft.city" type="search" maxlength="100" placeholder="Ex. Nantes" fluid />
        </IconField>
      </div>
      <div class="grid min-w-0 gap-1.5 sm:col-span-2">
        <label :for="`${id}-categories`" class="text-sm font-semibold text-slate-800">Catégories</label>
        <MultiSelect
          :input-id="`${id}-categories`" v-model="draft.categories" :options="missionCategories ?? []"
          option-label="name" option-value="id" placeholder="Toutes les catégories"
          filter filter-placeholder="Rechercher une catégorie" filter-locale="fr-FR"
          :loading="loadingCategories" :disabled="categoriesError" :max-selected-labels="2"
          :selection-limit="50" selected-items-label="{0} catégories sélectionnées" fluid
        >
          <template #option="{ option }"><MissionCategoryLabel :category="option" /></template>
        </MultiSelect>
        <div v-if="categoriesError" class="flex flex-wrap items-center gap-1 text-sm text-slate-600">
          <span>Catégories indisponibles.</span>
          <Button type="button" label="Réessayer" size="small" text @click="loadCategories" />
        </div>
      </div>
      <div class="grid min-w-0 gap-1.5">
        <label :for="`${id}-sort`" class="text-sm font-semibold text-slate-800">Trier par</label>
        <Select :input-id="`${id}-sort`" v-model="draft.sort" :options="sortOptions"
          option-label="label" option-value="value" fluid />
      </div>
    </div>
    <div class="flex flex-wrap justify-end gap-2 border-t border-violet-100 pt-4">
      <Button v-if="hasFilters" type="button" label="Réinitialiser" severity="secondary" text @click="reset" />
      <Button type="submit" label="Appliquer les filtres">
        <template #icon><PhFunnel class="size-4" aria-hidden="true" /></template>
      </Button>
    </div>
  </form>
</template>
