export const applicationStatuses = {
  PENDING: { label: "En attente", tone: "warn" },
  ACCEPTED: { label: "Acceptée", tone: "success" },
  REJECTED: { label: "Refusée", tone: "danger" },
  WITHDRAWN: { label: "Retirée", tone: "secondary" },
} as const;

export type ApplicationStatus = keyof typeof applicationStatuses;
export type ApplicationPage<T> = { applications: T[]; nextCursor: string | null };
