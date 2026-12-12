import { defineStore } from "pinia";
import { ref, watch } from "vue";
import { useSessionStore } from "./session";

export type UserNotice = {
  createdAt: string;
  readAt: string | null;
  id: string;
} & ({
  type: "ACCOUNT_VERIFIED" | "ACCOUNT_REJECTED" | "ACCOUNT_MANUAL_REVIEW";
  data: { verificationId: number };
} | {
  type: "APPLICATION_RECEIVED" | "APPLICATION_WITHDRAWN" | "APPLICATION_ACCEPTED" | "APPLICATION_REJECTED" | "APPLICATION_PENDING";
  data: { missionId: number; missionTitle: string; count: number };
});

export const manualReviewMessage = "La vérification automatique n’a pas abouti. Notre équipe va examiner votre dossier manuellement. Cela peut prendre quelques heures.";

export function noticeDetail(item: UserNotice) {
  if (item.type === "ACCOUNT_MANUAL_REVIEW") return manualReviewMessage;
  if ("missionTitle" in item.data) return item.data.missionTitle;
  return item.type === "ACCOUNT_VERIFIED"
    ? "Votre statut étudiant est confirmé."
    : "Vous pouvez soumettre de nouveaux justificatifs depuis votre profil.";
}

export function noticeTitle({ type, data }: UserNotice) {
  switch (type) {
    case "ACCOUNT_VERIFIED": return "Compte étudiant vérifié";
    case "ACCOUNT_MANUAL_REVIEW": return "Vérification manuelle en attente";
    case "ACCOUNT_REJECTED": return "Vérification du compte refusée";
    case "APPLICATION_RECEIVED": return data.count === 1 ? "Nouvelle candidature" : `${data.count} nouvelles candidatures`;
    case "APPLICATION_WITHDRAWN": return data.count === 1 ? "Candidature retirée" : `${data.count} candidatures retirées`;
    case "APPLICATION_ACCEPTED": return "Candidature acceptée";
    case "APPLICATION_REJECTED": return "Candidature non retenue";
    case "APPLICATION_PENDING": return "Candidature de nouveau en attente";
    default: return "Nouvelle notification";
  }
}

export const useNotifications = defineStore("notifications", () => {
  const session = useSessionStore();
  const unread = ref(0);
  const items = ref<UserNotice[]>([]);
  const cursor = ref<string | null>(null);
  const unreadOnly = ref(false);
  const open = ref(false);
  const loading = ref(false);
  const error = ref("");
  let listVersion = 0;
  let countVersion = 0;

  watch(() => session.session, () => {
    listVersion++;
    countVersion++;
    unread.value = 0;
    items.value = [];
    cursor.value = null;
    unreadOnly.value = loading.value = open.value = false;
    error.value = "";
  }, { flush: "sync" });

  function receive(item: UserNotice) {
    if (!session.session || items.value.some(row => row.id === item.id)) return false;
    unread.value++;
    items.value.unshift(item);
    if (!open.value && items.value.length > 15) items.value.length = 15;
    return true;
  }

  async function load(more = false) {
    if (!session.session || (more && (!cursor.value || loading.value))) return;
    const version = ++listVersion;
    const previousFirst = items.value[0]?.id;
    const params = new URLSearchParams();
    if (unreadOnly.value) params.set("unreadOnly", "true");
    if (more && cursor.value) params.set("cursor", cursor.value);
    loading.value = true;
    error.value = "";
    try {
      const response = await session.fetchAuthenticated("api/notifications?" + params);
      if (!response?.ok) throw new Error();
      const page: { items: UserNotice[]; nextCursor: string | null } = await response.json();
      if (version !== listVersion) return;
      // Keep notifications that arrived while the first page was loading.
      const current = items.value;
      const boundary = current.findIndex(item => item.id === previousFirst);
      const keep = more ? current : current.slice(0, boundary < 0 ? current.length : boundary);
      items.value = [...new Map([...keep, ...page.items].map(item => [item.id, item])).values()];
      cursor.value = page.nextCursor;
    } catch {
      if (version === listVersion) error.value = "Impossible de charger les notifications.";
    } finally {
      if (version === listVersion) loading.value = false;
    }
  }

  async function refresh() {
    if (!session.session) return;
    if (open.value) void load();
    const version = ++countVersion;
    try {
      const response = await session.fetchAuthenticated("api/notifications/unread-count");
      if (!response?.ok) throw new Error();
      const { count } = await response.json();
      if (version === countVersion) unread.value = count;
    } catch {
      if (version === countVersion && open.value) error.value = "Compteur indisponible.";
    }
  }

  async function mark(id?: string) {
    const account = session.session;
    try {
      const path = id ? id + "/read" : "read-all";
      const response = await session.fetchAuthenticated("api/notifications/" + path, { method: "PATCH" });
      if (!response?.ok) throw new Error();
      if (session.session === account) void refresh();
    } catch {
      if (session.session === account) error.value = "Impossible de marquer la lecture.";
    }
  }

  return { unread, items, cursor, unreadOnly, loading, open, error, receive, load, refresh, mark };
});
