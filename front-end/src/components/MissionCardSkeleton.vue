<script setup lang="ts">
import Skeleton from "primevue/skeleton";

defineProps<{
  variant: "feed" | "detail" | "myMissions" | "applications";
  focused?: boolean;
}>();
</script>

<template>
  <div
    aria-hidden="true" class="grid gap-3 border bg-white p-5 motion-reduce:[&_.p-skeleton]:animate-none"
    :class="variant === 'feed' ? 'rounded-3xl border-violet-100' : 'rounded-2xl border-slate-200'"
  >
    <div
      v-if="variant === 'feed'"
      class="grid grid-cols-[minmax(4rem,28%)_minmax(0,1fr)] gap-3 max-[506px]:grid-cols-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-5"
    >
      <div class="min-h-32 overflow-hidden rounded-2xl max-[506px]:-mx-5 max-[506px]:-mt-5 max-[506px]:aspect-video max-[506px]:min-h-0 max-[506px]:rounded-t-[23px] max-[506px]:rounded-b-none sm:min-h-40">
        <Skeleton width="100%" height="100%" border-radius="0" />
      </div>
      <div class="flex min-w-0 flex-col gap-3">
        <Skeleton width="72%" height="1.5rem" />
        <Skeleton width="54%" height="1rem" />
        <div class="grid gap-2">
          <Skeleton width="100%" height="0.75rem" />
          <Skeleton width="80%" height="0.75rem" />
        </div>
        <div class="mt-auto flex items-center justify-between gap-2">
          <Skeleton width="40%" height="1.25rem" border-radius="999px" />
          <Skeleton width="3.75rem" height="1.5rem" border-radius="999px" />
        </div>
      </div>
    </div>
    <template v-else>
      <div class="flex items-start justify-between gap-3">
        <div class="grid min-w-0 flex-1 gap-2">
          <Skeleton :width="variant === 'detail' ? '72%' : '60%'" :height="variant === 'detail' ? '2rem' : '1.5rem'" />
          <Skeleton v-if="variant === 'applications'" width="45%" height="0.875rem" />
        </div>
        <Skeleton :width="variant === 'applications' ? '5.5rem' : '4rem'" height="1.5rem" border-radius="999px" />
      </div>
      <Skeleton v-if="variant !== 'applications'" width="7rem" height="1.25rem" border-radius="999px" />
      <div class="flex items-center justify-between gap-2">
        <Skeleton width="45%" height="1rem" />
        <Skeleton v-if="variant === 'applications'" width="4rem" height="1.5rem" border-radius="999px" />
      </div>
      <div v-if="variant === 'detail' || focused || variant === 'applications'" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Skeleton v-for="photo in 2" :key="photo" width="100%" height="auto" border-radius="0.75rem" class="aspect-4/3" />
      </div>
      <Skeleton v-if="variant === 'applications'" width="7rem" height="1.25rem" border-radius="999px" />
      <div class="grid gap-2">
        <Skeleton width="96%" height="0.875rem" />
        <Skeleton width="76%" height="0.875rem" />
      </div>
    </template>
    <div v-if="variant === 'myMissions'" class="flex flex-wrap justify-end gap-2">
      <Skeleton v-for="action in 3" :key="action" width="5.25rem" height="2.25rem" />
    </div>
    <div v-else class="flex items-center justify-between gap-3 border-t border-slate-200 pt-3">
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <Skeleton shape="circle" size="2.25rem" class="shrink-0" />
        <Skeleton width="45%" height="0.875rem" />
      </div>
      <Skeleton width="5.25rem" height="2.25rem" />
    </div>
  </div>
</template>
