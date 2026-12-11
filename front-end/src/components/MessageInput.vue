<script setup lang="ts">
import { PhSmiley } from "@phosphor-icons/vue";
import { usePrimeVue } from "primevue/config";
import Popover, { type PopoverMethods } from "primevue/popover";
import { nextTick, ref, useId, watch } from "vue";

const draft = defineModel<string>({ required: true });
const props = withDefaults(defineProps<{ disabled?: boolean; label?: string; submitOnEnter?: boolean }>(), {
  label: "Ton message",
});
const emit = defineEmits<{ submit: []; blur: [] }>();
const input = ref<HTMLTextAreaElement>();
const emojiButton = ref<HTMLButtonElement>();
const emojiPopover = ref<PopoverMethods>();
const showEmojis = ref(false);
const emojiId = useId();
const { config } = usePrimeVue();
const maxLength = 4000;
const emojis = ["😀", "😄", "😂", "🥰", "😍", "😊", "😉", "🤔", "😅", "😮", "😢", "😎", "🙌", "👏", "👍", "🙏", "👋", "💪", "❤️", "💜", "🎉", "✨", "✅", "📅"];

watch(() => props.disabled, (disabled) => {
  if (disabled) emojiPopover.value?.hide();
});

watch(showEmojis, (visible, _, onCleanup) => {
  if (!visible) return;
  const dismissOutside = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Node) || emojiButton.value?.contains(target)
      || document.getElementById(emojiId)?.contains(target)) return;
    emojiPopover.value?.hide();
  };
  document.addEventListener("click", dismissOutside, true);
  onCleanup(() => document.removeEventListener("click", dismissOutside, true));
}, { flush: "sync" });

function onEscape(event: KeyboardEvent) {
  if (!showEmojis.value) return;
  event.stopPropagation();
  emojiPopover.value?.hide();
  emojiButton.value?.focus();
}

function onEnter(event: KeyboardEvent) {
  if (!props.submitOnEnter || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  emojiPopover.value?.hide();
  emit("submit");
}

async function insertEmoji(emoji: string) {
  const element = input.value;
  if (!element || props.disabled) return;
  const { selectionStart, selectionEnd } = element;
  const result = draft.value.slice(0, selectionStart) + emoji + draft.value.slice(selectionEnd);
  if (result.length > maxLength) return;
  draft.value = result;
  emojiPopover.value?.hide();
  await nextTick();
  element.focus();
  element.setSelectionRange(selectionStart + emoji.length, selectionStart + emoji.length);
}
</script>

<template>
  <div class="relative min-w-0 flex-1" @keydown.esc="onEscape">
    <div class="flex items-end rounded-3xl border border-slate-200 bg-slate-100 focus-within:ring-2 focus-within:ring-violet-300">
      <textarea
        ref="input" v-model="draft" rows="1" :maxlength="maxLength" :aria-label="label" :disabled="disabled"
        placeholder="Écris un message…" class="min-h-10 max-h-36 min-w-0 flex-1 resize-none rounded-3xl bg-transparent px-3 py-2 text-base outline-none [field-sizing:content]"
        @blur="emit('blur')" @keydown.enter="onEnter"
      />
      <button
        ref="emojiButton" type="button" aria-label="Choisir un émoji" title="Choisir un émoji"
        aria-haspopup="dialog" :aria-expanded="showEmojis" :aria-controls="showEmojis ? emojiId : undefined" :disabled="disabled"
        class="grid size-10 shrink-0 place-items-center rounded-full text-violet-800 hover:bg-violet-100 focus-visible:outline-2 disabled:opacity-50"
        @click="emojiPopover?.toggle($event)"
      ><PhSmiley class="size-5" aria-hidden="true" /></button>
    </div>
    <Popover
      ref="emojiPopover" append-to="body" unstyled :dismissable="false" :close-on-escape="false"
      :base-z-index="Math.max(config.zIndex?.modal ?? 1100, config.zIndex?.overlay ?? 1000)"
      :pt="{ root: { id: emojiId, 'aria-label': 'Émojis', class: 'translate-y-1 rounded-2xl border border-violet-200 bg-white p-2 shadow-lg data-[p-popover-flipped=true]:-translate-y-1' } }"
      @show="showEmojis = true" @hide="showEmojis = false"
    >
      <div class="grid grid-cols-6 gap-1" @keydown.esc="onEscape">
        <button
          v-for="(emoji, index) in emojis" :key="emoji" type="button" :autofocus="index === 0"
          class="grid size-7 place-items-center rounded-lg text-lg hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-500 sm:size-8"
          @click="insertEmoji(emoji)"
        >{{ emoji }}</button>
      </div>
    </Popover>
  </div>
</template>
