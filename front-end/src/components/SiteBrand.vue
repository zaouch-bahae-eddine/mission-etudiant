<script setup lang="ts">
import logo from "../assets/logo2.png";

defineProps<{ stacked?: boolean }>();
</script>

<template>
  <span class="inline-flex items-center gap-2" :class="{ 'flex-col text-center': stacked }">
    <img
      :src="logo" alt="" :width="stacked ? 108 : 54" :height="stacked ? 72 : 36"
      class="shrink-0 rounded-md object-contain"
      :class="stacked ? 'h-[72px] w-[108px]' : 'h-9 w-[54px]'"
    />
    <span>LeJobEtudiant</span>
  </span>
</template>
