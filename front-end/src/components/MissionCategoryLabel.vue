<script setup lang="ts">
import { computed } from "vue";
import { loadMissionCategories, missionCategories, missionCategoryImage, type MissionCategory } from "../missionCategories";

const props = defineProps<{ categoryId?: number | null; category?: MissionCategory; textOnly?: boolean }>();
const category = computed(() => props.category ?? missionCategories.value?.find(({ id }) => id === props.categoryId));
if (!props.category) void loadMissionCategories().catch(() => undefined);
</script>

<template>
  <span class="inline-flex min-w-0 items-center gap-2 text-sm text-slate-600">
    <img v-if="!textOnly" :src="missionCategoryImage(category?.name)" alt="" width="32" height="32"
      class="h-[32px] w-[32px] shrink-0 rounded-md object-cover" loading="lazy" />
    <span class="wrap-anywhere">{{ category?.name ?? (categoryId ? "Catégorie de mission" : "Sans catégorie") }}</span>
  </span>
</template>
