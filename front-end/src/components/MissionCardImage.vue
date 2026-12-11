<script setup lang="ts">
import { computed, ref } from "vue";
import { missionCategories, missionCategoryImage } from "../missionCategories";

const props = defineProps<{ categoryId?: number | null; imageUrl?: string }>();
const failedImage = ref<string>();
const photo = computed(() => props.imageUrl === failedImage.value ? undefined : props.imageUrl);
const fallback = computed(() => missionCategoryImage(
  missionCategories.value?.find(({ id }) => id === props.categoryId)?.name,
));
</script>

<template>
  <div class="relative min-h-32 overflow-hidden rounded-2xl sm:min-h-40">
    <img v-if="photo" :key="photo" :src="photo" alt="Photo de la mission"
      class="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" @error="failedImage = photo" />
    <img v-else :src="fallback" alt="" class="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />
  </div>
</template>
