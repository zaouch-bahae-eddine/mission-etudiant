<script setup lang="ts">
import moneyBag from "../assets/Icône-de-sac-argent.png";

defineProps<{ price: string | number; fixedDecimals?: boolean }>();
const amount = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const decimalAmount = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
</script>

<template>
  <span class="relative mr-4 inline-flex w-fit shrink-0 items-center rounded-full bg-emerald-50 py-1 pr-9 pl-2.5 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-100 ring-inset">
    {{ (fixedDecimals ? decimalAmount : amount).format(Number(price)) }}<span class="sr-only"> euros</span>
    <img
      :src="moneyBag" alt="" width="52" height="52" decoding="async"
      class="pointer-events-none absolute top-1/2 -right-4 size-[52px] -translate-y-1/2 object-contain"
    />
  </span>
</template>
