<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router";
import type { MissionImage } from "../missionImages";
import MissionCardImage from "./MissionCardImage.vue";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";
import MissionSchedule from "./MissionSchedule.vue";

defineProps<{
  mission: {
    title: string;
    description: string;
    location: string;
    datetime: string;
    price: string;
    categoryId?: number | null;
    images?: MissionImage[];
  };
  to?: RouteLocationRaw;
  fullDescription?: boolean;
}>();

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });
</script>

<template>
  <div class="grid grid-cols-[minmax(4rem,28%)_minmax(0,1fr)] gap-3 max-[506px]:grid-cols-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-5">
    <MissionCardImage
      :category-id="mission.categoryId" :image-url="mission.images?.find(({ position }) => position === 0)?.url"
      class="max-[506px]:-mx-5 max-[506px]:-mt-5 max-[506px]:aspect-video max-[506px]:min-h-0 max-[506px]:rounded-b-none"
    />
    <div class="flex min-w-0 flex-col gap-3">
      <header class="grid gap-1">
        <h2 class="wrap-anywhere text-lg font-bold">
          <RouterLink v-if="to" :to="to" class="text-violet-900 hover:underline">{{ mission.title }}</RouterLink>
          <template v-else>{{ mission.title }}</template>
        </h2>
        <MissionSchedule :location="mission.location" :datetime="mission.datetime" />
      </header>
      <MissionCategoryLabel v-if="fullDescription" :category-id="mission.categoryId" />
      <p class="wrap-anywhere text-sm text-slate-700" :class="fullDescription ? 'whitespace-pre-wrap' : 'line-clamp-2'">
        {{ mission.description }}
      </p>
      <div class="mt-auto flex items-end gap-2" :class="fullDescription ? 'justify-end' : 'justify-between'">
        <MissionCategoryLabel v-if="!fullDescription" :category-id="mission.categoryId" />
        <span class="shrink-0 rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-900">
          {{ euro.format(Number(mission.price)) }}
        </span>
      </div>
    </div>
  </div>
</template>
