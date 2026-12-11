<script setup lang="ts">
import mascot from "../assets/Taupe-mascotte-en-mission.png";

withDefaults(defineProps<{
  title: string;
  titleId?: string;
  description?: string;
  showMascot?: boolean;
  illustration?: { src: string; width: number; height: number };
}>(), {
  showMascot: true,
});
</script>

<template>
  <header
    class="page-banner relative isolate flex w-full items-center overflow-hidden"
    :class="showMascot ? 'h-[180px] sm:h-[200px] lg:h-[220px]' : 'min-h-28 py-5 sm:min-h-32'"
  >
    <div class="page-header__halo" aria-hidden="true"></div>
    <div class="page-header__ring" aria-hidden="true"></div>
    <img
      v-if="showMascot"
      :src="illustration?.src ?? mascot" alt="" :width="illustration?.width ?? 2172" :height="illustration?.height ?? 724"
      class="pointer-events-none absolute right-2 bottom-2 h-[calc(100%-1rem)] object-contain"
      :class="illustration ? 'w-[44%] object-center' : 'w-[calc(100%-1rem)] object-right'"
    />
    <div class="relative ml-[5%] grid gap-1 sm:gap-1.5" :class="showMascot ? 'max-w-[50%] sm:max-w-[53%]' : 'mr-[5%] min-w-0'">
      <h1 :id="titleId" class="page-header__title page-banner__title wrap-anywhere font-bold">
        <slot name="title">{{ title }}</slot>
      </h1>
      <p v-if="description" class="page-header__description mt-1.5 max-w-[22ch] text-xs leading-snug text-[#513975] sm:max-w-[32ch] sm:text-[0.95rem]">
        {{ description }}
      </p>
    </div>
  </header>
</template>

<style scoped>
.page-header__halo,
.page-header__ring {
  position: absolute;
  pointer-events: none;
  border-radius: 50%;
}

.page-header__halo {
  top: -30%;
  right: -3%;
  width: clamp(10rem, 42%, 23rem);
  aspect-ratio: 1;
  background: radial-gradient(circle, rgb(255 255 255 / 62%) 0%, rgb(255 255 255 / 0%) 72%);
}

.page-header__ring {
  right: 12%;
  bottom: -34%;
  width: clamp(8rem, 29%, 16rem);
  aspect-ratio: 1;
  border: 1px solid rgb(116 79 168 / 11%);
}

@media (prefers-reduced-motion: no-preference) {
  .page-header__title {
    animation: page-header-enter 650ms ease-in-out both;
  }

  .page-header__description {
    animation: page-header-enter 700ms ease-in-out 110ms both;
  }

  .page-header__halo {
    animation: page-header-halo 12s ease-in-out infinite;
  }
}

@keyframes page-header-enter {
  from {
    opacity: 0;
    transform: translateY(8px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes page-header-halo {
  0%, 100% {
    opacity: 0.65;
    transform: translateY(0) scale(0.98);
  }

  50% {
    opacity: 0.9;
    transform: translateY(6px) scale(1.05);
  }
}
</style>
