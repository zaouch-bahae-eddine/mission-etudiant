<script setup lang="ts">
import { PhArrowsDownUp, PhCaretDown, PhMagnifyingGlass, PhMapPin, PhSquaresFour } from "@phosphor-icons/vue";
import { computed, nextTick, onMounted, reactive, ref, useId, watch } from "vue";
import Button from "primevue/button";
import InputText from "primevue/inputtext";
import IconField from "primevue/iconfield";
import InputIcon from "primevue/inputicon";
import Popover, { type PopoverMethods } from "primevue/popover";
import CommuneFields from "./CommuneFields.vue";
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
const categorySearch = ref("");
const hasFilters = computed(() => !!(draft.q || draft.city || draft.postalCode || draft.categories.length || draft.sort !== "recent"));
const popover = ref<PopoverMethods>();
const panelHeading = ref<HTMLElement>();
const activeFilter = ref<"location" | "categories" | "sort">("location");
const filterOpen = ref(false);
const filterControls = computed(() => [
  {
    key: "location",
    label: "Localisation",
    value: [draft.city, draft.postalCode].filter(Boolean).join(" · "),
    icon: PhMapPin,
  },
  {
    key: "categories",
    label: "Catégories",
    value: draft.categories.length ? String(draft.categories.length) : "",
    icon: PhSquaresFour,
  },
  {
    key: "sort",
    label: "Tri",
    value: draft.sort === "recent" ? "" : sortOptions.find(({ value }) => value === draft.sort)?.label,
    icon: PhArrowsDownUp,
  },
] as const);
const activeFilterLabel = computed(() => filterControls.value.find(({ key }) => key === activeFilter.value)?.label);
function searchableCategory(value: string) {
  return value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}
const visibleCategories = computed(() => {
  const search = searchableCategory(categorySearch.value);
  return (missionCategories.value ?? []).filter(({ name }) => searchableCategory(name).includes(search));
});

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
  Object.assign(draft, { q: "", city: "", postalCode: "", sort: "recent", categories: [] });
  apply();
}

function apply() {
  popover.value?.hide();
  emit("apply", { ...draft, categories: [...draft.categories] });
}

function selectSort(sort: MissionFeedFilters["sort"]) {
  draft.sort = sort;
  apply();
}

function clearFilter(filter: "location" | "categories") {
  const cleared = filter === "location" ? { city: "", postalCode: "" } : { categories: [] };
  Object.assign(draft, cleared);
  popover.value?.hide();
  emit("apply", { ...props.filters, categories: [...props.filters.categories], ...cleared });
}

function showFilter(key: typeof activeFilter.value, event: MouseEvent) {
  if (filterOpen.value && activeFilter.value === key) {
    popover.value?.hide();
    return;
  }
  if (key === "categories") categorySearch.value = "";
  activeFilter.value = key;
  popover.value?.show(event);
  if (filterOpen.value) void nextTick(() => {
    popover.value?.alignOverlay();
    panelHeading.value?.focus();
  });
}
</script>

<template>
  <form
    aria-label="Filtrer les missions"
    class="mission-filters grid gap-3 rounded-3xl border border-violet-100 bg-white p-3 shadow-[0_6px_22px_-16px_#5b378e66] sm:p-4"
    @submit.prevent="apply"
  >
    <div class="flex min-w-0 items-center gap-1 rounded-full border border-violet-100 bg-violet-50/60 p-1 focus-within:border-violet-400 sm:gap-2">
      <label :for="`${id}-keywords`" class="sr-only">Rechercher par mots-clés</label>
      <IconField class="min-w-0 flex-1">
        <InputIcon><PhMagnifyingGlass class="size-4 text-violet-500" aria-hidden="true" /></InputIcon>
        <InputText
          :id="`${id}-keywords`" v-model="draft.q" type="search" maxlength="120"
          placeholder="Rechercher une mission" fluid
          class="min-h-10 rounded-full! border-0! bg-transparent! text-sm! shadow-none! focus:outline-none!"
        />
      </IconField>
      <Button type="submit" label="Rechercher" size="small" class="mr-[6px]! shrink-0 rounded-full! p-[6px]!" />
    </div>
    <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Filtres de recherche">
      <button
        v-for="filter in filterControls" :key="filter.key" type="button" aria-haspopup="dialog"
        :aria-expanded="filterOpen && activeFilter === filter.key"
        :aria-controls="filterOpen && activeFilter === filter.key ? `${id}-filters` : undefined"
        class="inline-flex min-h-9 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
        :class="filter.value || (filterOpen && activeFilter === filter.key)
          ? 'border-violet-200 bg-violet-100 text-violet-950 hover:bg-violet-200/70'
          : 'border-violet-100 bg-white text-violet-800 hover:bg-violet-50'"
        @click="showFilter(filter.key, $event)"
      >
        <component :is="filter.icon" class="size-4 shrink-0" aria-hidden="true" />
        <span>{{ filter.label }}</span>
        <span v-if="filter.value" class="truncate font-medium">{{ filter.value }}</span>
        <PhCaretDown class="ml-0.5 size-3 shrink-0" aria-hidden="true" />
      </button>
      <Button
        v-if="hasFilters" type="button" label="Réinitialiser" severity="danger" text size="small"
        class="rounded-full! px-2.5! py-1.5! text-xs!"
        @click="reset"
      />
    </div>
  </form>

  <Popover
    ref="popover" :pt="{ root: { id: `${id}-filters`, 'aria-label': activeFilterLabel } }"
    @show="filterOpen = true" @hide="filterOpen = false"
  >
    <form class="mission-filter-panel grid w-[min(19rem,calc(100vw-4rem))] gap-3" @submit.prevent="apply">
      <h2 ref="panelHeading" tabindex="-1" autofocus class="sr-only">{{ activeFilterLabel }}</h2>
      <CommuneFields v-if="activeFilter === 'location'" v-model:city="draft.city" v-model:postal-code="draft.postalCode" filter-mode />
      <div v-else-if="activeFilter === 'categories'" class="grid min-w-0 gap-2">
        <IconField>
          <InputIcon><PhMagnifyingGlass class="size-4 text-violet-500" aria-hidden="true" /></InputIcon>
          <InputText v-model="categorySearch" type="search" aria-label="Rechercher une catégorie" placeholder="Rechercher une catégorie" fluid />
        </IconField>
        <div v-if="categoriesError" class="flex flex-wrap items-center gap-1 text-sm text-slate-600">
          <span>Catégories indisponibles.</span>
          <Button type="button" label="Réessayer" size="small" text @click="loadCategories" />
        </div>
        <p v-else-if="loadingCategories" role="status" class="px-2 py-1 text-sm text-slate-600">Chargement des catégories…</p>
        <p v-else-if="!visibleCategories.length" role="status" class="px-2 py-1 text-sm text-slate-600">Aucune catégorie trouvée.</p>
        <fieldset v-else class="grid max-h-[min(16rem,35dvh)] gap-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
          <legend class="sr-only">Choisir les catégories</legend>
          <label
            v-for="category in visibleCategories" :key="category.id"
            class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-violet-50 has-checked:bg-violet-100/70 has-disabled:cursor-default has-disabled:opacity-50"
          >
            <input
              v-model="draft.categories" type="checkbox" :value="category.id"
              :disabled="draft.categories.length >= 50 && !draft.categories.includes(category.id)"
              class="size-4 shrink-0 accent-violet-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
            />
            <MissionCategoryLabel :category="category" />
          </label>
        </fieldset>
      </div>
      <fieldset v-else class="grid gap-1">
        <legend class="sr-only">Trier par</legend>
        <label
          v-for="option in sortOptions" :key="option.value"
          class="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-violet-50 has-checked:bg-violet-100/70"
        >
          <input
            type="radio" :name="`${id}-sort`" :value="option.value" :checked="draft.sort === option.value"
            class="size-4 shrink-0 accent-violet-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500"
            @change="selectSort(option.value)"
          />
          {{ option.label }}
        </label>
      </fieldset>
      <div v-if="activeFilter !== 'sort'" class="flex flex-wrap items-center justify-between gap-2">
        <Button
          v-if="activeFilter === 'categories' && (draft.categories.length || filters.categories.length)"
          type="button" label="Effacer les catégories" severity="danger" text size="small" class="rounded-full!"
          @click="clearFilter('categories')"
        />
        <Button
          v-if="activeFilter === 'location' && (draft.city || draft.postalCode || filters.city || filters.postalCode)"
          type="button" label="Effacer la localisation" severity="danger" text size="small" class="rounded-full!"
          @click="clearFilter('location')"
        />
        <Button type="submit" label="Appliquer" size="small" class="ml-auto rounded-full! px-4!" />
      </div>
    </form>
  </Popover>
</template>

<style scoped>
.mission-filter-panel :deep(label) {
  color: #4a3b62;
  font-size: 0.8125rem;
}

.mission-filter-panel :deep(.p-inputtext),
.mission-filter-panel :deep(.p-select) {
  min-height: 2.75rem;
  border-color: #e8def7;
  border-radius: 0.75rem;
  background: #fcfaff;
}

.mission-filter-panel :deep(.p-inputtext:focus),
.mission-filter-panel :deep(.p-select.p-focus) {
  border-color: #8b5dc6;
}
</style>
