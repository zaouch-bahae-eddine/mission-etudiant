import { defineStore } from "pinia";
import { shallowRef } from "vue";

type AccountRole = "student" | "client";

type Session = {
  role: AccountRole;
  accessToken: string;
  refreshToken: string;
};

export const useSessionStore = defineStore("session", () => {
  const session = shallowRef<Session | null>(null);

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

    const tokens: Partial<Session> = await response.json();
    if (typeof tokens.accessToken !== "string" || typeof tokens.refreshToken !== "string") {
      throw new Error("La réponse du service de connexion est invalide.");
    }

    const encodedClaims = tokens.accessToken.split(".")[1];
    const claims = encodedClaims && JSON.parse(atob(encodedClaims.replaceAll("-", "+").replaceAll("_", "/")));
    const role = claims?.role;
    if (role !== "student" && role !== "client") {
      throw new Error("La réponse du service de connexion est invalide.");
    }

    session.value = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, role };
  }

  function login(email: string, password: string) {
    return authenticate("login", { email, password }, "L’adresse e-mail ou le mot de passe est incorrect.");
  }

  function loginWithGoogle(idToken: string) {
    return authenticate("google/login", { idToken }, "La connexion avec Google a été refusée.");
  }

  function signOut() {
    session.value = null;
  }

  return { session, login, loginWithGoogle, signOut };
});
