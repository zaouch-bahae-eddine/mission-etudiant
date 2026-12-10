<script setup lang="ts">
import { ref } from "vue";
import Dialog from "primevue/dialog";
import type { MissionImage } from "../missionImages";

defineProps<{ images: MissionImage[] }>();
const active = ref<MissionImage>();
const visible = ref(false);

function open(image: MissionImage) {
  active.value = image;
  visible.value = true;
}
</script>

<template>
  <section v-if="images.length" aria-label="Photos de la mission">
    <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <li v-for="(image, index) in images" :key="image.id">
        <button
          type="button" class="block w-full cursor-zoom-in overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          :aria-label="`Agrandir la photo ${index + 1} de la mission`" @click="open(image)"
        >
          <img :src="image.url" alt="" class="aspect-4/3 w-full object-cover" loading="lazy" />
        </button>
      </li>
    </ul>
    <Dialog v-model:visible="visible" header="Photo de la mission" modal class="w-[min(94vw,60rem)]">
      <img v-if="active" :src="active.url" alt="Photo de la mission" class="mx-auto max-h-[75dvh] object-contain" />
    </Dialog>
  </section>
</template>
