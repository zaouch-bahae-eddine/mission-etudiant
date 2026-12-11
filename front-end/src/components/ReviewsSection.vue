<script setup lang="ts">
import { PhStar } from "@phosphor-icons/vue";
import MissionAuthor from "./MissionAuthor.vue";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";
import type { Review } from "../reviews";
import { Routes } from "../router";

defineProps<{ reviews: Review[] }>();
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" });
</script>

<template>
  <section class="grid gap-4 rounded-2xl border border-slate-200 bg-white p-6">
    <h2 class="text-xl font-bold">Avis</h2>
    <p v-if="!reviews.length" class="text-sm text-slate-600">Aucun avis publié.</p>
    <ul v-else class="grid divide-y divide-slate-200">
      <li v-for="review in reviews" :key="review.id" class="grid gap-2 py-4 first:pt-0 last:pb-0">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <MissionAuthor
            :id="review.reviewerId" :name="review.reviewerFirstName" :avatar-url="review.reviewerAvatarUrl"
            :has-public-profile="review.reviewerHasPublicProfile" heading="Auteur de l’avis"
          />
          <span class="inline-flex items-center gap-1 font-semibold text-violet-900">
            <PhStar weight="fill" class="size-4" aria-hidden="true" />
            {{ review.rating }} / 5
          </span>
          <time :datetime="review.createdAt" class="text-sm text-slate-600">
            {{ dateFormat.format(new Date(review.createdAt)) }}
          </time>
        </div>
        <div v-if="review.missionTitle" class="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <RouterLink
            v-if="review.missionAvailable" :to="{ name: Routes.MISSION_DETAILS.name, params: { id: review.missionId } }"
            class="font-semibold text-violet-800 hover:underline"
          >{{ review.missionTitle }}</RouterLink>
          <span v-else>{{ review.missionTitle }}</span>
          <MissionCategoryLabel :category-id="review.missionCategoryId" />
        </div>
        <p v-if="review.comment" class="whitespace-pre-wrap wrap-anywhere text-sm text-slate-700">{{ review.comment }}</p>
      </li>
    </ul>
    <slot />
  </section>
</template>
