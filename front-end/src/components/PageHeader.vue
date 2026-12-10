<script setup lang="ts">
import mascot from "../assets/Taupe-mascotte-en-mission.png";

withDefaults(defineProps<{
  title: string;
  description?: string;
  illustration?: { src: string; width: number; height: number };
}>(), {
  description: "Découvre les missions près de chez toi, à ton rythme.",
});
</script>

<template>
  <header class="page-header relative isolate flex h-[180px] w-full items-center overflow-hidden rounded-2xl sm:h-[200px] lg:h-[220px]">
    <div class="page-header__halo" aria-hidden="true"></div>
    <div class="page-header__ring" aria-hidden="true"></div>
    <img
      :src="illustration?.src ?? mascot" alt="" :width="illustration?.width ?? 2172" :height="illustration?.height ?? 724"
      class="page-header__mascot pointer-events-none absolute right-2 bottom-2 h-[calc(100%-1rem)] object-contain"
      :class="illustration ? 'w-[44%] object-center' : 'w-[calc(100%-1rem)] object-right'"
    />
    <div class="relative ml-[5%] grid max-w-[50%] gap-1 sm:max-w-[53%] sm:gap-1.5">
      <h1 class="page-header__title text-[clamp(1.125rem,3.5vw,2.625rem)] leading-tight font-bold tracking-tight text-[oklch(0.25_0.08_255.42)]">
        {{ title }}
      </h1>
      <div class="page-header__description grid gap-0.5 sm:gap-1">
        <p class="text-xs font-semibold text-violet-900 sm:text-sm">Bienvenue !</p>
        <p class="max-w-xs text-xs leading-snug text-slate-700 sm:text-sm">
          {{ description }}
        </p>
      </div>
    </div>
  </header>
</template>

<style scoped>
.page-header {
  background: linear-gradient(110deg, #eee8ff 0%, #f5eafa 57%, #ffecd8 100%);
}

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

.page-header__mascot {
  transform-origin: 78% 60%;
}

@media (prefers-reduced-motion: no-preference) {
  .page-header__title {
    animation: page-header-enter 650ms ease-in-out both;
  }

  .page-header__description {
    animation: page-header-enter 700ms ease-in-out 110ms both;
  }

  .page-header__mascot {
    animation: page-header-breathe 7s ease-in-out infinite;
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

@keyframes page-header-breathe {
  50% { transform: scale(1.02); }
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
