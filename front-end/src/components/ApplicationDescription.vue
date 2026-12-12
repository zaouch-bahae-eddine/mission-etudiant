<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";

const props = defineProps<{ description: string }>();
const paragraph = ref<HTMLParagraphElement>();
const expanded = ref(false);
const truncated = ref(false);
let observer: ResizeObserver | undefined;

function measure() {
  const element = paragraph.value;
  if (element && !expanded.value) {
    truncated.value = element.scrollHeight > element.clientHeight;
  }
}

onMounted(() => {
  observer = new ResizeObserver(measure);
  observer.observe(paragraph.value!);
});
onUnmounted(() => observer?.disconnect());
watch(() => props.description, measure, { flush: "post" });
</script>

<template>
  <div class="min-w-0">
    <p ref="paragraph" class="whitespace-pre-wrap wrap-anywhere text-sm text-slate-700" :class="{ 'line-clamp-2': !expanded }">{{ description }}</p>
    <button
      v-if="truncated"
      type="button"
      class="mt-1 cursor-pointer text-xs font-semibold text-violet-700 hover:underline"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      {{ expanded ? "Voir moins" : "Lire la suite" }}
    </button>
  </div>
</template>
