import { defineStore } from "pinia";
import { ref } from "vue";

type Session = {
  accessToken: string;
  refreshToken: string;
};

const storageKey = "mission-etudiant.session";

function isSession(value: unknown): value is Session {
  return typeof value === "object" && value !== null
    && "accessToken" in value && typeof value.accessToken === "string" && !!value.accessToken
    && "refreshToken" in value && typeof value.refreshToken === "string" && !!value.refreshToken;
}

function restoreSession(): Session | null {
  try {
    const stored = sessionStorage.getItem(storageKey);
    const value: unknown = stored ? JSON.parse(stored) : null;
    return isSession(value) ? value : null;
  } catch {
    return null;
  }
}

export const useSessionStore = defineStore("session", () => {
  const session = ref<Session | null>(restoreSession());
  let pendingRefresh: { account: Session; result: Promise<boolean> } | undefined;

  function persistSession() {
    try {
      if (session.value) sessionStorage.setItem(storageKey, JSON.stringify(session.value));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // The session still works in memory when browser storage is unavailable.
    }
  }

  async function authenticate(path: string, body: object, invalidMessage: string) {
    const response = await fetch(`${import.meta.env.BASE_URL}api/auth/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (response.status === 401 || response.status === 403) {
      throw new Error(invalidMessage);
    }
    if (!response.ok) {
      throw new Error("La connexion est indisponible pour le moment.");
    }

    const tokens: unknown = await response.json();
    if (!isSession(tokens)) {
      throw new Error("La réponse du service de connexion est invalide.");
    }

    session.value = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
    persistSession();
  }

  function login(email: string, password: string) {
    return authenticate("login", { email, password }, "L’adresse e-mail ou le mot de passe est incorrect.");
  }

  function loginWithGoogle(idToken: string) {
    return authenticate("google/login", { idToken }, "La connexion avec Google a été refusée.");
  }

  function signOut() {
    session.value = null;
    persistSession();
  }

  async function renewAccessToken(account: Session) {
    const response = await fetch(`${import.meta.env.BASE_URL}api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: account.refreshToken }),
    });
    if (session.value !== account) return false;
    if (response.status === 401 || response.status === 403) return false;
    if (!response.ok) throw new Error("Impossible de renouveler la connexion.");

    const { accessToken } = await response.json();
    if (session.value !== account) return false;
    if (typeof accessToken !== "string" || !accessToken) {
      throw new Error("La réponse du service de connexion est invalide.");
    }
    account.accessToken = accessToken;
    persistSession();
    return true;
  }

  async function fetchAuthenticated(path: string, options?: RequestInit): Promise<Response | undefined> {
    const account = session.value;
    if (!account || options?.signal?.aborted) return;

    const headers = new Headers(options?.headers);
    function send(token: string) {
      headers.set("Authorization", "Bearer " + token);
      return fetch(import.meta.env.BASE_URL + path, { ...options, headers });
    }

    const token = account.accessToken;
    let response = await send(token);
    if (session.value !== account || options?.signal?.aborted) return;
    if (response.status !== 401) return response;

    if (account.accessToken === token) {
      if (pendingRefresh?.account !== account) {
        const result = renewAccessToken(account).finally(() => {
          if (pendingRefresh?.result === result) pendingRefresh = undefined;
        });
        pendingRefresh = { account, result };
      }
      const renewed = await pendingRefresh.result;
      if (session.value !== account || options?.signal?.aborted) return;
      if (!renewed) {
        signOut();
        return response;
      }
    }

    response = await send(account.accessToken);
    if (session.value !== account || options?.signal?.aborted) return;
    if (response.status === 401) signOut();
    return response;
  }

  return { session, login, loginWithGoogle, signOut, fetchAuthenticated };
});
