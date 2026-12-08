<script setup lang="ts">
import { computed } from "vue";
import { Temporal } from "temporal-polyfill";
import FullCalendar, { type CalendarOptions, type EventInput } from "@fullcalendar/vue3";
import timeGrid from "@fullcalendar/vue3/timegrid";
import interaction from "@fullcalendar/vue3/interaction";
import fr from "@fullcalendar/vue3/locales/fr";
import monarch from "@fullcalendar/vue3/themes/monarch";
import "@fullcalendar/vue3/skeleton.css";
import "@fullcalendar/vue3/themes/monarch/theme.css";
import "@fullcalendar/vue3/themes/monarch/palettes/purple.css";
import type { AvailabilityRange, AvailabilitySlot } from "../availability";

const props = defineProps<{ slots: AvailabilitySlot[]; busy: boolean }>();
const emit = defineEmits<{
  create: [range: AvailabilityRange];
  edit: [id: number];
  change: [id: number, range: AvailabilityRange];
}>();

function toRange(start: string, end: string): AvailabilityRange | undefined {
  if (!start || !end) return;
  const date = Temporal.PlainDate.from(start.slice(0, 10));
  const endDate = end.slice(0, 10);
  const startTime = start.slice(11, 16);
  const endTime = end.slice(11, 16);
  if (date.toString() === endDate && startTime < endTime) {
    return { dayOfWeek: date.dayOfWeek, startTime, endTime };
  }
  if (endTime === "00:00" && date.add({ days: 1 }).toString() === endDate) {
    return { dayOfWeek: date.dayOfWeek, startTime, endTime: "24:00" };
  }
}

const events = computed<EventInput[]>(() => props.slots.map((slot) => ({
  id: String(slot.id),
  title: "Disponible",
  allDay: false,
  daysOfWeek: [slot.dayOfWeek % 7],
  startTime: slot.startTime,
  endTime: slot.endTime,
})));

function changeEvent(info: Parameters<NonNullable<CalendarOptions["eventDrop"]>>[0] |
  Parameters<NonNullable<CalendarOptions["eventResize"]>>[0]) {
  const { event } = info;
  const range = toRange(event.startStr, event.endStr);
  const id = Number(event.id);
  info.revert();
  if (range && !props.busy) emit("change", id, range);
}

const options = computed<CalendarOptions>(() => ({
  plugins: [monarch, timeGrid, interaction],
  locale: fr,
  timeZone: "UTC",
  firstDay: 1,
  initialView: "timeGridWeek",
  // FullCalendar needs an anchor date even when we only display weekdays.
  initialDate: "2000-01-03",
  headerToolbar: false,
  dayHeaderFormat: { weekday: "long" },
  dayHeaderDidMount: ({ el, weekdayText }) => {
    el.closest('[role="columnheader"]')?.setAttribute("aria-label", weekdayText);
  },
  allDaySlot: false,
  slotDuration: "00:30",
  snapDuration: "00:15",
  scrollTime: "08:00",
  height: 650,
  selectable: !props.busy,
  editable: !props.busy,
  eventResizableFromStart: true,
  eventTimeFormat: { hour: "2-digit", minute: "2-digit", hour12: false },
  events: events.value,
  selectAllow: ({ startStr, endStr, allDay }) => !allDay && !!toRange(startStr, endStr),
  eventAllow: ({ startStr, endStr, allDay }) => !allDay && !!toRange(startStr, endStr),
  select: ({ startStr, endStr, view }) => {
    const range = toRange(startStr, endStr);
    view.calendar.unselect();
    if (range && !props.busy) emit("create", range);
  },
  eventClick: ({ event }) => {
    if (!props.busy) emit("edit", Number(event.id));
  },
  eventDrop: changeEvent,
  eventResize: changeEvent,
}));
</script>

<template>
  <div class="overflow-x-auto">
    <FullCalendar class="min-w-[42rem]" :options="options" />
  </div>
</template>
