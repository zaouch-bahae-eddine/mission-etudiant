import { createRouter, createWebHistory } from "vue-router";
import HomePage from "../HomePage.vue";
import { useSessionStore } from "../stores/session";

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/verification-etudiante",
      name: "student-verification",
      component: () => import("../StudentVerificationPage.vue"),
    },
    { path: "/", name: "home", component: HomePage },
    {
      path: "/profil",
      name: "profile",
      component: () => import("../ProfilePage.vue"),
      beforeEnter: () => (useSessionStore().session ? true : { name: "login" }),
    },
    {
      path: "/connexion",
      name: "login",
      component: () => import("../LoginPage.vue"),
    },
  ],
});

export default router;
