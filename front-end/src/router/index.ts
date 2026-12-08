import { createRouter, createWebHistory } from "vue-router";
import HomePage from "../HomePage.vue";
import { useSessionStore } from "../stores/session";

export const Routes = {
  HOME: { name: "home", path: "/" },
  PROFILE: { name: "profile", path: "/profil" },
  STUDENTS: { name: "students", path: "/etudiants" },
  PUBLIC_STUDENT: { name: "public-student", path: "/etudiants/:id" },
  AVAILABILITY: { name: "availability", path: "/disponibilites" },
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
      path: Routes.PROFILE.path,
      name: Routes.PROFILE.name,
      component: () => import("../ProfilePage.vue"),
      beforeEnter: () => useSessionStore().session
        ? true
        : { name: Routes.LOGIN.name, query: { redirect: Routes.PROFILE.name } },
    },
    {
      ...Routes.AVAILABILITY,
      component: () => import("../AvailabilityPage.vue"),
      beforeEnter: () => useSessionStore().session
        ? true
        : { name: Routes.LOGIN.name, query: { redirect: Routes.AVAILABILITY.name } },
    },
    {
      path: Routes.LOGIN.path,
      name: Routes.LOGIN.name,
      component: () => import("../LoginPage.vue"),
    },
    { path: Routes.HOME.path, name: Routes.HOME.name, component: HomePage },
  ],
});

export default router;
