<script setup lang="ts">
import { useId } from "vue";
import { PhSealCheck } from "@phosphor-icons/vue";

defineProps<{ overlay?: boolean }>();
const tooltipId = useId();
</script>

<template>
  <span class="group inline-flex shrink-0" :class="overlay ? 'absolute -right-0.5 -bottom-0.5' : 'relative'">
    <span
      :tabindex="overlay ? undefined : 0"
      role="img"
      aria-label="Identité vérifiée"
      :aria-describedby="tooltipId"
      class="inline-grid cursor-help place-items-center rounded-full bg-white text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-700"
      :class="overlay ? 'size-5 ring-1 ring-white' : 'size-6'"
    ><PhSealCheck class="size-full" weight="fill" aria-hidden="true" /></span>
    <span
      :id="tooltipId"
      role="tooltip"
      class="invisible absolute top-full z-10 pt-2 group-hover:visible group-focus-within:visible"
      :class="overlay ? 'left-0 w-44' : 'left-1/2 w-56 -translate-x-1/2'"
    >
      <span class="block rounded-md bg-slate-900 p-2 text-center text-xs font-normal text-white">
        L’identité de ce compte a été vérifiée.
      </span>
    </span>
  </span>
</template>
