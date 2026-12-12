<script setup lang="ts">
import { computed } from "vue";
import Card from "primevue/card";
import { PhCheck } from "@phosphor-icons/vue";
import { skillIcon, skillKey } from "../skillIcons";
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
const skills = computed(() => {
  const unique = new Map<string, Skill>();
  for (const skill of props.selection?.catalog ?? []) {
    const key = skillKey(skill.name);
    const existing = unique.get(key);
    if (!existing || (!selected.value.has(existing.id) && selected.value.has(skill.id))) {
      unique.set(key, skill);
    }
  }
  return Array.from(unique, ([key, skill]) => ({
    ...skill, key, icon: skillIcon(key), pressed: selected.value.has(skill.id),
  }));
});
const count = computed(() => skills.value.filter(skill => skill.pressed).length);
</script>

<template>
  <Card>
    <template #title><h2 class="text-xl font-bold">Quels sont vos talents ?</h2></template>
    <template #subtitle>
      <p class="text-sm leading-relaxed text-slate-600">
        Sélectionnez les compétences qui vous correspondent pour trouver des missions faites pour vous.
      </p>
    </template>
    <template #content>
      <div class="grid gap-4">
        <Message v-if="error" severity="error">{{ error }}</Message>
        <template v-if="selection">
          <ul v-if="skills.length" class="flex flex-wrap gap-2.5" :aria-busy="saving">
            <li v-for="skill in skills" :key="skill.key" class="max-w-full">
              <button
                type="button"
                class="skill max-w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-800"
                :aria-pressed="skill.pressed"
                :disabled="!hasProfile"
                :aria-disabled="saving || !hasProfile"
                @click="!saving && hasProfile && emit('toggle', skill.id)"
              >
                <component :is="skill.icon" class="skill-icon shrink-0" :size="22" weight="duotone" aria-hidden="true" />
                <span class="min-w-0 wrap-anywhere">{{ skill.name }}</span>
                <PhCheck class="skill-check shrink-0" :size="14" weight="bold" aria-hidden="true" />
              </button>
            </li>
          </ul>
          <p v-else class="text-sm text-slate-600">Le catalogue est vide.</p>

          <p role="status" class="text-sm font-medium text-violet-700">
            {{ count }} {{ count === 1 ? "compétence sélectionnée" : "compétences sélectionnées" }}
          </p>
          <p v-if="!hasProfile" class="text-sm text-slate-600">
            Enregistrez votre profil étudiant pour sélectionner vos compétences.
          </p>
        </template>
        <p v-else-if="!error" role="status">Chargement des compétences…</p>
      </div>
    </template>
  </Card>
</template>

<style scoped>
.skill {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 6px 14px;
  border: 1px solid #eae7ef;
  border-radius: 9999px;
  background: #f8f7fa;
  color: #413b50;
  font-size: 14px;
  font-weight: 500;
}

.skill-icon { color: #77738a; }
.skill-check { opacity: 0; }

.skill[aria-pressed="true"] {
  background: #ede9fe;
  border-color: #8b5cf6;
  color: var(--color-violet-700);
}

.skill[aria-pressed="true"] .skill-icon { color: inherit; }
.skill[aria-pressed="true"] .skill-check { opacity: 1; }
.skill[aria-disabled="false"] { cursor: pointer; }

@media (hover: hover) {
  .skill[aria-disabled="false"]:hover { background: #f1eff6; }
  .skill[aria-disabled="false"][aria-pressed="true"]:hover { background: #e5defe; }
}

@media (prefers-reduced-motion: no-preference) {
  .skill {
    transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease, transform 180ms ease;
  }
  .skill[aria-disabled="false"]:active { transform: scale(0.96); }
  .skill-icon { transition: color 180ms ease; }
  .skill-check { transition: opacity 180ms ease; }
}
</style>
