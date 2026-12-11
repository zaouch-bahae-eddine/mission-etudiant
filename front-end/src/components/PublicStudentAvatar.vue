<script setup lang="ts">
import { computed, ref, watch } from "vue";

const props = defineProps<{ name: string; url: string | null }>();
const unavailable = ref(false);
const initials = computed(() => props.name.trim().split(/\s+/).slice(0, 2)
  .map((part) => Array.from(part)[0] ?? "").join("").toUpperCase());

watch(() => props.url, () => { unavailable.value = false; });
</script>

<template>
  <div class="grid shrink-0 place-items-center overflow-hidden rounded-full bg-violet-100 font-bold text-violet-800" aria-hidden="true">
    <img v-if="url && !unavailable" :src="url" alt="" class="h-full w-full object-cover" loading="lazy" decoding="async" @error="unavailable = true" />
    <span v-else>{{ initials || "?" }}</span>
  </div>
</template>
