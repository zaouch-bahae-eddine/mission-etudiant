<script setup lang="ts">
import { PhCalendarDots } from "@phosphor-icons/vue";
import { computed } from "vue";
import { RouterLink } from "vue-router";
import Badge from "primevue/badge";
import Button from "primevue/button";
import Card from "primevue/card";
import Message from "primevue/message";
import { isFullDay, weekdays, type AvailabilitySlot } from "../availability";
import { Routes } from "../router";

const props = defineProps<{ slots: AvailabilitySlot[] | undefined; error?: string; edit?: boolean }>();

const days = computed(() => weekdays.map((name, index) => ({
  name,
  slots: (props.slots ?? [])
    .filter((slot) => slot.dayOfWeek === index + 1)
    .sort((a, b) => a.startTime.localeCompare(b.startTime)),
})).filter(({ slots }) => slots.length > 0));
</script>

<template>
  <Card>
    <template #title><h2 class="text-xl font-bold">Disponibilités habituelles</h2></template>
    <template #content>
      <div class="grid justify-items-start gap-4">
        <Message v-if="error" severity="error">{{ error }}</Message>
        <p v-else-if="!slots" role="status">Chargement des disponibilités…</p>
        <p v-else-if="!days.length" class="text-sm text-slate-600">Aucun créneau enregistré.</p>
        <dl v-else class="grid w-full divide-y divide-slate-200 text-sm">
          <div v-for="day in days" :key="day.name" class="grid gap-1 py-2 sm:grid-cols-[7rem_1fr]">
            <dt class="font-semibold">{{ day.name }}</dt>
            <dd>
              <ul class="flex flex-wrap gap-2">
                <li v-for="slot in day.slots" :key="slot.id" class="flex items-center">
                  <Badge v-if="isFullDay(slot)" severity="success" value="Toute la journée" />
                  <span v-else class="rounded-md bg-violet-50 px-2 py-1 text-violet-900">
                    {{ slot.startTime }}–{{ slot.endTime }}
                  </span>
                </li>
              </ul>
            </dd>
          </div>
        </dl>
        <Button
          v-if="edit"
          :as="RouterLink"
          :pt="{ root: { to: { name: Routes.AVAILABILITY.name } } }"
          :label="slots?.length === 0 ? 'Ajouter mes disponibilités' : 'Modifier mes disponibilités'"
          outlined
        >
          <template #icon><PhCalendarDots class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>
    </template>
  </Card>
</template>
