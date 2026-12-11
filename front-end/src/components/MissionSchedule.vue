<script setup lang="ts">
import { PhCalendarDots, PhMapPin } from "@phosphor-icons/vue";

defineProps<{ location: string; datetime: string }>();

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});
</script>

<template>
  <p class="flex flex-wrap items-center gap-x-4 gap-y-1 pb-3 text-sm text-slate-600">
    <span class="inline-flex min-w-0 items-center gap-1.5">
      <PhMapPin class="size-4 shrink-0" aria-hidden="true" />
      <span class="wrap-anywhere">{{ location }}</span>
    </span>
    <span class="inline-flex items-center gap-1.5">
      <PhCalendarDots class="size-4 shrink-0" aria-hidden="true" />
      <time :datetime="datetime">{{ dateFormat.format(new Date(datetime)) }}</time>
    </span>
  </p>
</template>
