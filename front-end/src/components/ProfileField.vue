<script setup lang="ts">
defineProps<{
  label: string;
  value: string | number | null | undefined;
}>();
</script>

<template>
  <div class="min-w-0">
    <dt class="text-sm font-semibold text-slate-600">{{ label }}</dt>
    <dd class="whitespace-pre-wrap break-words">{{ value ?? "Non renseigné" }}</dd>
  </div>
</template>
