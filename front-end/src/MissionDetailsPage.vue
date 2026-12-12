<script setup lang="ts">
import AccountWorkspacePage from "./AccountWorkspacePage.vue";
import MissionCardContent from "./components/MissionCardContent.vue";
import MissionGallery from "./components/MissionGallery.vue";
import MissionCategoryLabel from "./components/MissionCategoryLabel.vue";
import MissionSchedule from "./components/MissionSchedule.vue";
import MissionPriceBadge from "./components/MissionPriceBadge.vue";
</script>

<template>
  <AccountWorkspacePage workspace="detail">
    <template #mission-content="{ mission }">
      <MissionCardContent v-if="!mission.images?.length" :mission="mission" full-description />
      <template v-else>
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="wrap-anywhere text-2xl font-bold text-mission-title">{{ mission.title }}</h2>
          <MissionPriceBadge :price="mission.price" />
        </div>
        <MissionSchedule :location="mission.location" :datetime="mission.datetime" />
        <MissionGallery :key="mission.id" :images="mission.images" />
        <MissionCategoryLabel :category-id="mission.categoryId" />
        <p class="whitespace-pre-wrap wrap-anywhere text-slate-700">{{ mission.description }}</p>
      </template>
    </template>
  </AccountWorkspacePage>
</template>
