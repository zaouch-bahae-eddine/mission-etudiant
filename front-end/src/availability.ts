export const availabilityEndpoint = "api/students/me/availability";
export const weekdays = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

export type AvailabilityRange = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

export type AvailabilitySlot = AvailabilityRange & { id: number };

export const fullDayHours = { startTime: "00:00", endTime: "24:00" } as const;

export function isFullDay({ startTime, endTime }: AvailabilityRange) {
  return startTime === fullDayHours.startTime && endTime === fullDayHours.endTime;
}
