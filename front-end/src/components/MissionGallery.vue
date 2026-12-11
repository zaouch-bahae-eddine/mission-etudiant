<script setup lang="ts">
import { computed, ref } from "vue";
import Dialog from "primevue/dialog";
import type { MissionImage } from "../missionImages";

const props = defineProps<{ images: MissionImage[] }>();
const activeId = ref<string>();
const active = computed(() => props.images.find(({ id }) => id === activeId.value) ?? props.images[0]);
const visible = ref(false);

function open(image: MissionImage) {
  activeId.value = image.id;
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
      <template v-if="images.length > 1" #footer>
        <div class="flex w-full flex-wrap justify-center gap-2" role="group" aria-label="Photos de la mission">
          <button
            v-for="(image, index) in images" :key="image.id" type="button"
            :aria-label="`Afficher la photo ${index + 1}`" :aria-pressed="image.id === active?.id"
            class="size-14 overflow-hidden rounded-xl border-2 bg-slate-100 p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 sm:size-16"
            :class="image.id === active?.id ? 'border-violet-700' : 'border-transparent hover:border-violet-300'"
            @click="activeId = image.id"
          >
            <img :src="image.url" alt="" class="h-full w-full rounded-lg object-cover" loading="lazy" decoding="async" />
          </button>
        </div>
      </template>
    </Dialog>
  </section>
</template>
