<script setup lang="ts">
defineProps<{ price: string | number; fixedDecimals?: boolean }>();
const amount = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const decimalAmount = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
</script>

<template>
  <span class="inline-flex w-fit shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-semibold whitespace-nowrap text-emerald-900 ring-1 ring-emerald-100 ring-inset">
    {{ (fixedDecimals ? decimalAmount : amount).format(Number(price)) }}
    <span aria-hidden="true">€</span>
    <span class="sr-only"> euros</span>
  </span>
</template>
