<script setup lang="ts">
import { PhStar } from "@phosphor-icons/vue";
import MissionAuthor from "./MissionAuthor.vue";
import { loadMissionCategories, missionCategories, missionCategoryImage } from "../missionCategories";
import type { Review } from "../reviews";
import { Routes } from "../router";

defineProps<{ reviews: Review[] }>();
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" });
void loadMissionCategories().catch(() => undefined);

function categoryName(id?: number | null) {
  return missionCategories.value?.find((category) => category.id === id)?.name;
}
</script>

<template>
  <section class="grid gap-2 rounded-2xl border border-violet-100 bg-white p-4 sm:p-5">
    <h2 class="text-xl font-bold">Avis</h2>
    <p v-if="!reviews.length" class="text-sm text-slate-600">Aucun avis publié.</p>
    <ul v-else class="divide-y divide-violet-100">
      <li v-for="review in reviews" :key="review.id" class="grid gap-2 px-2 py-3 hover:bg-violet-50/35">
        <div class="flex items-start justify-between gap-2">
          <div class="review-byline relative min-w-0 flex-1">
            <MissionAuthor
              :id="review.reviewerId" :name="review.reviewerFirstName" :avatar-url="review.reviewerAvatarUrl"
              :has-public-profile="review.reviewerHasPublicProfile" heading="Auteur de l’avis"
            />
            <time :datetime="review.createdAt" class="absolute right-0 bottom-0.5 left-[50px] truncate text-xs text-slate-500">
              {{ dateFormat.format(new Date(review.createdAt)) }}
            </time>
          </div>
          <span class="mt-1 inline-flex shrink-0 gap-0.5" role="img" :aria-label="`${review.rating} étoiles sur 5`">
            <PhStar
              v-for="star in 5" :key="star" :weight="star <= review.rating ? 'fill' : 'regular'"
              class="size-3.5 sm:size-4" :class="star <= review.rating ? 'text-amber-500' : 'text-amber-300'" aria-hidden="true"
            />
          </span>
        </div>
        <component
          v-if="review.missionTitle" :is="review.missionAvailable ? 'RouterLink' : 'div'"
          :to="review.missionAvailable ? { name: Routes.MISSION_DETAILS.name, params: { id: review.missionId } } : undefined"
          class="flex items-center gap-2 rounded-xl bg-violet-50 px-2 py-1.5"
          :class="{ 'hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-500': review.missionAvailable }"
        >
          <img
            :src="missionCategoryImage(categoryName(review.missionCategoryId))" alt="" width="32" height="32"
            class="size-8 shrink-0 rounded-lg object-cover" loading="lazy"
          />
          <span class="grid min-w-0">
            <span class="wrap-anywhere text-sm font-semibold text-mission-title">{{ review.missionTitle }}</span>
            <span class="wrap-anywhere text-xs text-violet-700">
              {{ categoryName(review.missionCategoryId) ?? (review.missionCategoryId ? "Catégorie de mission" : "Sans catégorie") }}
            </span>
          </span>
        </component>
        <p v-if="review.comment" class="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-slate-700">{{ review.comment }}</p>
      </li>
    </ul>
    <slot />
  </section>
</template>

<style scoped>
.review-byline :deep(> :is(a, button)) {
  max-width: 100%;
  align-items: flex-start;
  gap: 10px;
  padding: 0;
}

.review-byline :deep(> :is(a, button) > :first-child) {
  width: 40px;
  height: 40px;
}

.review-byline :deep(> :is(a, button) > span) {
  overflow: hidden;
  padding-top: 2px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
