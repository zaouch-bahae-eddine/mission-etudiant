<template>
  <Toast group="messaging" :breakpoints="{ '480px': { width: 'calc(100vw - 2rem)', right: '1rem' } }" />
  <RouterView />
</template>

<script setup lang="ts">
import Toast from "primevue/toast";
</script>
