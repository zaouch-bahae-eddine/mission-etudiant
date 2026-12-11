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
  MISSION_DETAILS: { name: "mission-details", path: "/missions/:id" },
  MESSAGES: { name: "messages", path: "/messagerie" },
  MY_MISSIONS: { name: "my-missions", path: "/mes-missions" },
  LOGIN: { name: "login", path: "/connexion" },
  STUDENT_VERIFICATION: { name: "student-verification", path: "/student-verification" },
};
export const verificationAnchor = "#verification-compte";

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior(to) {
    if (to.name === Routes.MISSION_DETAILS.name) return { top: 0 };
    if (to.name === Routes.PROFILE.name && to.hash === verificationAnchor) {
      return { el: verificationAnchor, top: 80 };
    }
  },
  routes: [
    { ...Routes.STUDENTS, component: () => import("../StudentDirectoryPage.vue") },
    {
      path: Routes.STUDENT_VERIFICATION.path,
      name: Routes.STUDENT_VERIFICATION.name,
      component: () => import("../StudentVerificationPage.vue"),
    },
    {
      path: "/espace",
      component: () => import("../AccountLayout.vue"),
      redirect: { name: Routes.MISSIONS.name },
      meta: { requiresSession: true },
      children: [
        { ...Routes.PUBLIC_STUDENT, meta: { requiresSession: false }, component: () => import("../PublicStudentPage.vue") },
        { ...Routes.PROFILE, component: () => import("../ProfilePage.vue") },
        { ...Routes.AVAILABILITY, component: () => import("../AvailabilityPage.vue") },
        { ...Routes.MISSIONS, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "feed" } },
        { ...Routes.MISSION_DETAILS, component: () => import("../MissionDetailsPage.vue") },
        { ...Routes.MY_MISSIONS, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "myMissions" } },
        { ...Routes.APPLICATIONS, component: () => import("../AccountWorkspacePage.vue"), props: { workspace: "applications" } },
        { ...Routes.MESSAGES, component: () => import("../MessagingPage.vue") },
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
  const { session } = useSessionStore();
  if (to.name === Routes.HOME.name && session) return { name: Routes.MISSIONS.name, replace: true };
  if (to.meta.requiresSession && !session) {
    if (to.name === Routes.MISSION_DETAILS.name) {
      return { name: Routes.LOGIN.name, query: { redirect: Routes.MISSION_DETAILS.name, mission: to.params.id } };
    }
    return { name: Routes.LOGIN.name, query: { redirect: String(to.name) } };
  }
});

export default router;
