import type { AvailabilitySlot } from "./availability";
import type { ReviewResponse } from "./reviews";

export type StudentPreview = {
  id: number;
  name: string;
  avatarUrl: string | null;
  city: string | null;
  university: string | null;
  studyField: string | null;
  hourlyRate: number | string | null;
  isAvailable: boolean | null;
};

export type PublicStudent = StudentPreview & {
  studyLevel: string | null;
  bio: string | null;
  experience: string | null;
  hasDrivingLicense: boolean | null;
  hasVehicle: boolean | null;
  travelRadiusKm: number | null;
  verified: boolean;
  skills: { id: number; name: string }[];
  availability: AvailabilitySlot[];
  reviews: ReviewResponse[];
  reviewsNextCursor: string | null;
  reviewSummary: { count: number; average: number | null };
};

export type StudentDirectory = { students: StudentPreview[]; totalRecords: number; pageSize: number };

export async function fetchPublicStudents<T>(suffix: string, signal: AbortSignal): Promise<T | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}api/students/public${suffix}`, { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error();
  return response.json();
}

const euroFormat = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 0,
});

export function formatHourlyRate(rate: StudentPreview["hourlyRate"]) {
  return rate == null ? null : `${euroFormat.format(Number(rate))} / h`;
}
