import { useSessionStore } from "./stores/session";

export type Review = {
  id: number;
  missionId: number;
  reviewerId: number;
  reviewedUserId: number;
  rating: number;
  comment: string | null;
  createdAt: string;
  reviewerFirstName: string | null;
  reviewerAvatarUrl: string | null;
  reviewerHasPublicProfile: boolean;
  missionTitle: string | null;
  missionCategoryId?: number | null;
  missionAvailable: boolean;
};

export async function fetchReviewPage(userId: number, cursor: string, signal: AbortSignal) {
  const params = new URLSearchParams({ cursor });
  const result = await fetch(`${import.meta.env.BASE_URL}api/users/${userId}/reviews?${params}`, { signal });
  if (!result.ok) throw new Error();
  return result.json() as Promise<{ reviews: ReviewResponse[]; nextCursor: string | null }>;
}

export type ReviewResponse = Omit<Review, "reviewedUserId"> & { reviewedId: number };
export type ReviewTarget = Pick<Review, "missionId" | "reviewedUserId">;
type ReviewInput = Pick<Review, "reviewedUserId" | "rating" | "comment">;

export function toReview({ reviewedId, ...review }: ReviewResponse): Review {
  return { ...review, reviewedUserId: reviewedId };
}

export async function fetchEligibleReviews(signal: AbortSignal): Promise<ReviewTarget[]> {
  const response = await useSessionStore().fetchAuthenticated("api/reviews/eligible", { signal });
  if (!response?.ok) throw new Error();
  return response.json();
}

export async function submitReview(missionId: number, input: ReviewInput, signal: AbortSignal) {
  const { reviewedUserId, rating, comment } = input;
  return useSessionStore().fetchAuthenticated(`api/mission/${missionId}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reviewedId: reviewedUserId, rating, comment }),
    signal,
  });
}
