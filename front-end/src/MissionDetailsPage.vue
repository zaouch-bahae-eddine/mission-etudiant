<script setup lang="ts">
import AccountWorkspacePage from "./AccountWorkspacePage.vue";
import MissionCardContent from "./components/MissionCardContent.vue";
import MissionGallery from "./components/MissionGallery.vue";
import MissionCategoryLabel from "./components/MissionCategoryLabel.vue";
import MissionSchedule from "./components/MissionSchedule.vue";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });
</script>

<template>
  <AccountWorkspacePage workspace="detail">
    <template #mission-content="{ mission }">
      <MissionCardContent v-if="!mission.images?.length" :mission="mission" full-description />
      <template v-else>
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="wrap-anywhere text-2xl font-bold">{{ mission.title }}</h2>
          <span class="rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-900">
            {{ euro.format(Number(mission.price)) }}
          </span>
        </div>
        <MissionSchedule :location="mission.location" :datetime="mission.datetime" />
        <MissionGallery :key="mission.id" :images="mission.images" />
        <MissionCategoryLabel :category-id="mission.categoryId" />
        <p class="whitespace-pre-wrap wrap-anywhere text-slate-700">{{ mission.description }}</p>
      </template>
    </template>
  </AccountWorkspacePage>
</template>
