<script setup lang="ts">
import { useId } from "vue";

defineProps<{ align?: "end" }>();
const tooltipId = useId();
</script>

<template>
  <span class="group relative inline-flex shrink-0">
    <span
      tabindex="0"
      role="img"
      aria-label="Profil étudiant vérifié"
      :aria-describedby="tooltipId"
      class="inline-grid size-6 cursor-help place-items-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700"
    >✓</span>
    <span
      :id="tooltipId"
      role="tooltip"
      class="invisible absolute top-full z-10 pt-2 group-hover:visible group-focus-within:visible"
      :class="align === 'end' ? 'right-0 w-44' : 'left-1/2 w-56 -translate-x-1/2'"
    >
      <span class="block rounded-md bg-slate-900 p-2 text-center text-xs font-normal text-white">
        Une pièce d’identité valide et un certificat de scolarité ont été présentés.
      </span>
    </span>
  </span>
</template>
