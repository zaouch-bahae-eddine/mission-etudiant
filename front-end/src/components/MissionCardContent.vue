<script setup lang="ts">
import { PhArrowUpRight } from "@phosphor-icons/vue";
import { useId } from "vue";
import type { RouteLocationRaw } from "vue-router";
import type { MissionImage } from "../missionImages";
import MissionCardImage from "./MissionCardImage.vue";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";
import MissionSchedule from "./MissionSchedule.vue";
import MissionPriceBadge from "./MissionPriceBadge.vue";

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

const titleId = useId();
</script>

<template>
  <component
    :is="to ? 'RouterLink' : 'div'" :to="to" :aria-labelledby="to ? titleId : undefined"
    class="grid grid-cols-[minmax(4rem,28%)_minmax(0,1fr)] gap-3 max-[506px]:grid-cols-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-5"
    :class="{ 'group cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-500': to }"
  >
    <MissionCardImage
      :category-id="mission.categoryId" :image-url="mission.images?.find(({ position }) => position === 0)?.url"
      class="max-[506px]:-mx-5 max-[506px]:-mt-5 max-[506px]:aspect-video max-[506px]:min-h-0 max-[506px]:rounded-b-none"
      :class="{ 'max-[506px]:rounded-t-[23px]': to }"
    />
    <div class="flex min-w-0 flex-col gap-2.5">
      <header class="grid gap-1.5">
        <h2
          :id="titleId" class="text-mission-title wrap-anywhere text-lg font-bold"
          :class="{ 'inline-flex max-w-full items-baseline gap-1.5 leading-snug group-hover:text-violet-700 group-focus-visible:text-violet-700': to }"
        >
          <span class="min-w-0 wrap-anywhere">{{ mission.title }}</span>
          <PhArrowUpRight v-if="to" class="size-3.5 shrink-0 self-center text-violet-600" aria-hidden="true" />
        </h2>
        <MissionSchedule :location="mission.location" :datetime="mission.datetime" :class="{ 'pb-0! text-xs!': to }" />
      </header>
      <MissionCategoryLabel v-if="fullDescription" :category-id="mission.categoryId" />
      <p class="wrap-anywhere text-sm text-slate-700" :class="fullDescription ? 'whitespace-pre-wrap' : 'line-clamp-2'">
        {{ mission.description }}
      </p>
      <div class="mt-auto flex items-end gap-2" :class="fullDescription ? 'justify-end' : 'justify-between'">
        <MissionCategoryLabel
          v-if="!fullDescription" :category-id="mission.categoryId" text-only
          class="rounded-lg bg-violet-50 px-2.5 py-1 text-xs! font-medium text-violet-800!"
        />
        <MissionPriceBadge :price="mission.price" />
      </div>
    </div>
  </component>
</template>
