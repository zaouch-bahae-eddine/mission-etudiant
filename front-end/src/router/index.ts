import { createRouter, createWebHistory } from "vue-router";
import HomePage from "../HomePage.vue";
import { useSessionStore } from "../stores/session";

export const Routes = {
  HOME: { name: "home", path: "/" },
  PROFILE: { name: "profile", path: "/profil" },
  STUDENTS: { name: "students", path: "/etudiants" },
  PUBLIC_STUDENT: { name: "public-student", path: "/etudiants/:id" },
  AVAILABILITY: { name: "availability", path: "/disponibilites" },
  APPLICATIONS: { name: "applications", path: "/mes-candidatures" },
  MISSIONS: { name: "missions", path: "/missions" },
  MESSAGES: { name: "messages", path: "/messagerie" },
  MY_MISSIONS: { name: "my-missions", path: "/mes-missions" },
  LOGIN: { name: "login", path: "/connexion" },
  STUDENT_VERIFICATION: { name: "student-verification", path: "/student-verification" },
};

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { ...Routes.STUDENTS, component: () => import("../StudentDirectoryPage.vue") },
    { ...Routes.PUBLIC_STUDENT, component: () => import("../PublicStudentPage.vue") },
    {
      path: Routes.STUDENT_VERIFICATION.path,
      name: Routes.STUDENT_VERIFICATION.name,
      component: () => import("../StudentVerificationPage.vue"),
    },
    {
      path: "/espace",
      component: () => import("../AccountLayout.vue"),
      redirect: { name: Routes.PROFILE.name },
      meta: { requiresSession: true },
      children: [
        { ...Routes.PROFILE, component: () => import("../ProfilePage.vue") },
        { ...Routes.AVAILABILITY, component: () => import("../AvailabilityPage.vue") },
        { ...Routes.MISSIONS, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "feed" } },
        { ...Routes.MY_MISSIONS, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "myMissions" } },
        { ...Routes.APPLICATIONS, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "applications" } },
        { ...Routes.MESSAGES, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "messages" } },
      ],
    },
    {
      path: Routes.LOGIN.path,
      name: Routes.LOGIN.name,
      component: () => import("../LoginPage.vue"),
    },
    { path: Routes.HOME.path, name: Routes.HOME.name, component: HomePage },
  ],
});

router.beforeEach((to) => {
  if (to.meta.requiresSession && !useSessionStore().session) {
    return { name: Routes.LOGIN.name, query: { redirect: String(to.name) } };
  }
});

export default router;
