<script setup lang="ts">
import { computed } from "vue";
import Card from "primevue/card";
import Chip from "primevue/chip";
import Message from "primevue/message";

export type Skill = { id: number; name: string };
export type SkillSelection = { catalog: Skill[]; selectedIds: number[] };

const props = defineProps<{
  selection: SkillSelection | undefined;
  hasProfile: boolean;
  saving: boolean;
  error: string;
}>();
const emit = defineEmits<{ toggle: [id: number] }>();
const selected = computed(() => new Set(props.selection?.selectedIds));
</script>

<template>
  <Card>
    <template #title><h2 class="text-xl font-bold">Compétences</h2></template>
    <template #content>
      <div class="grid gap-4">
        <Message v-if="error" severity="error">{{ error }}</Message>
        <template v-if="selection">
          <ul v-if="selection.catalog.length" class="flex flex-wrap gap-2">
            <li v-for="skill in selection.catalog" :key="skill.id" class="max-w-full">
              <button
                type="button"
                class="max-w-full rounded-full text-left enabled:cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-800"
                :class="selected.has(skill.id) ? 'ring-2 ring-violet-700' : 'enabled:hover:ring-1 enabled:hover:ring-violet-500'"
                :aria-pressed="selected.has(skill.id)"
                :disabled="saving || !hasProfile"
                @click="emit('toggle', skill.id)"
              >
                <Chip class="max-w-full break-words">
                  <span v-if="selected.has(skill.id)" aria-hidden="true" class="font-bold text-violet-800">✓</span>
                  <span>{{ skill.name }}</span>
                </Chip>
              </button>
            </li>
          </ul>
          <p v-else class="text-sm text-slate-600">Le catalogue est vide.</p>

          <p v-if="!hasProfile" class="text-sm text-slate-600">
            Enregistre ton profil étudiant pour sélectionner tes compétences.
          </p>
        </template>
        <p v-else-if="!error" role="status">Chargement des compétences…</p>
      </div>
    </template>
  </Card>
</template>
