<script setup lang="ts">
import { computed, ref } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { loadMissionCategories, missionCategories, missionCategoryImage } from "../missionCategories";

const props = defineProps<{
  title: string;
  categoryId?: number | null;
  imageUrl?: string;
  to?: RouteLocationRaw;
  variant?: "compact" | "embedded";
}>();
const category = computed(() => missionCategories.value?.find(({ id }) => id === props.categoryId));
const failedImage = ref<string>();
const cover = computed(() => !props.imageUrl || failedImage.value === props.imageUrl
  ? missionCategoryImage(category.value?.name)
  : props.imageUrl);
void loadMissionCategories().catch(() => undefined);
</script>

<template>
  <component
    :is="to ? 'RouterLink' : 'div'" :to="to"
    class="flex min-w-0 items-center rounded-2xl text-left"
    :class="[
      variant === 'compact' ? 'gap-2 border border-violet-100 bg-violet-50/50 p-1.5'
        : variant === 'embedded' ? 'gap-2 p-1' : 'gap-3 border border-slate-200 bg-white p-2',
      to && 'hover:border-violet-200 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500',
    ]"
  >
    <img
      :src="cover" alt="" :width="variant ? 36 : 56" :height="variant ? 36 : 56" decoding="async"
      class="shrink-0 rounded-2xl bg-slate-100 object-cover"
      :class="variant ? 'size-9' : 'size-14'"
      @error="failedImage = imageUrl"
    />
    <span class="grid min-w-0 gap-0.5">
      <strong class="wrap-anywhere font-semibold text-slate-950" :class="variant ? 'line-clamp-1 text-xs' : 'line-clamp-2 text-sm'">{{ title }}</strong>
      <span class="wrap-anywhere text-slate-600" :class="variant ? 'text-[11px] leading-tight' : 'text-xs'">
        {{ category?.name ?? (categoryId ? "Catégorie de mission" : "Sans catégorie") }}
      </span>
    </span>
  </component>
</template>
