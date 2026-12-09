import { defineStore } from "pinia";
import { ref } from "vue";
import type { AccountInfo } from "../components/AccountInfoForm.vue";
import type { StudentProfile } from "../components/StudentProfileDetails.vue";
import { useSessionStore } from "./session";

type AccountProfile = AccountInfo & { id: number; email: string; avatarUrl: string | null };
type StudentResponse = {
  profile: (StudentProfile & { studentVerification: string | null }) | null;
  studentVerification: string | null;
};

export const studentProfilePath = "api/students/me/profile";

export const useAccountStore = defineStore("account", () => {
  const sessionStore = useSessionStore();
  const profile = ref<AccountProfile>();
  const studentProfile = ref<StudentProfile | null>();
  const studentVerification = ref<string | null>();
  const error = ref("");
  const studentProfileError = ref("");

  function reset() {
    profile.value = undefined;
    studentProfile.value = undefined;
    studentVerification.value = undefined;
    error.value = "";
    studentProfileError.value = "";
  }

  async function load(signal: AbortSignal) {
    const session = sessionStore.session;
    if (!session) return;

    async function read<T>(path: string): Promise<T | undefined> {
      const response = await sessionStore.fetchAuthenticated(path, { signal });
      if (!response || response.status === 401) return;
      if (!response.ok) throw new Error();
      const data: T = await response.json();
      if (!signal.aborted && sessionStore.session === session) return data;
    }

    await Promise.all([
      read<AccountProfile>("api/users/me").then((data) => {
        if (data) profile.value = data;
      }).catch(() => {
        if (!signal.aborted) error.value = "Impossible de charger les informations du profil.";
      }),
      read<StudentResponse>(studentProfilePath).then((data) => {
        if (!data) return;
        studentProfile.value = data.profile;
        studentVerification.value = data.studentVerification;
      }).catch(() => {
        if (!signal.aborted) studentProfileError.value = "Impossible de charger le profil étudiant.";
      }),
    ]);
  }

  return { profile, studentProfile, studentVerification, error, studentProfileError, load, reset };
});
