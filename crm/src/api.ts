export const labels = {
  MANUAL_REVIEW: "À examiner", VERIFIED: "Validée", REJECTED: "Refusée",
  PENDING: "En attente", PROCESSING: "Traitement automatique", AUTO_CHECK_PASSED: "Contrôle automatique réussi",
  RESUBMISSION_REQUIRED: "Nouvelles pièces demandées", TECHNICAL_ERROR: "Erreur technique",
};
export type Decision = "VERIFIED" | "REJECTED";
export type Verification = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  createdAt: string;
  processedAt: string | null;
  reason: string | null;
  actionable: boolean;
  status: keyof typeof labels;
  documents: { id: number; type: "IDENTITY_DOCUMENT" | "SCHOOL_CERTIFICATE"; extension: string }[];
};
export type Page = { items: Verification[]; total: number; nextCursor: string | null; admin: { name: string } };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let session: { accessToken: string; refreshToken: string } | undefined;
export function logout() { session = undefined; }

async function post(path: string, data: object) {
  return fetch("/api/auth/" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), cache: "no-store",
  });
}

export async function login(email: string, password: string) {
  const res = await post("login", { email, password });
  if (!res.ok) {
    const message = [400, 401, 403].includes(res.status)
      ? "Connexion impossible. Vérifiez votre adresse et votre mot de passe."
      : "Le service de connexion est indisponible. Réessayez dans un instant.";
    throw new ApiError(res.status, message);
  }
  session = await res.json();
}

export async function request(path: string, options: RequestInit = {}) {
  const current = session;
  if (!current) throw new ApiError(401, "Reconnectez-vous pour continuer.");
  const send = () => fetch("/api/crm/verifications" + path, {
    ...options, cache: "no-store",
    headers: { Authorization: "Bearer " + current.accessToken, ...options.headers },
  });
  let response = await send();
  if (response.status === 401 && session === current) {
    const renewed = await post("refresh", { refreshToken: current.refreshToken });
    if (renewed.ok && session === current) {
      current.accessToken = (await renewed.json()).accessToken;
      response = await send();
    }
  }
  if (session !== current) throw new DOMException("Session terminée", "AbortError");
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: "Session expirée. Reconnectez-vous.",
      403: "Ce compte n’est pas autorisé à accéder au CRM.",
      404: "Ce dossier ou ce justificatif n’est plus disponible.",
      409: "Une autre décision ou une nouvelle demande a remplacé ce dossier. Actualisez la liste.",
    };
    throw new ApiError(response.status, messages[response.status] ?? "Service indisponible. Réessayez dans un instant.");
  }
  return response;
}
