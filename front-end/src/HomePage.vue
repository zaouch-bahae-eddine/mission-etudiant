<script setup lang="ts">
import { RouterLink } from "vue-router";
import { PhArrowRight, PhBookOpen, PhBriefcase, PhHandHeart, PhShoppingBag, PhSignIn, PhTicket, PhUserCircle, PhUsersThree } from "@phosphor-icons/vue";
import heroImage from "./assets/mission-etudiant-hero.webp";
import SiteBrand from "./components/SiteBrand.vue";
import { useSessionStore } from "./stores/session";

const sessionStore = useSessionStore();
const examples = [
  {
    category: "Événementiel",
    title: "Accueil du public",
    description:
      "Accueillir les visiteurs et les orienter pendant un événement.",
    icon: PhTicket,
    color: "lavender",
  },
  {
    category: "Commerce",
    title: "Renfort en boutique",
    description:
      "Renseigner les clients et épauler l’équipe pendant les périodes chargées.",
    icon: PhShoppingBag,
    color: "peach",
  },
  {
    category: "Soutien scolaire",
    title: "Aide aux devoirs",
    description: "Aider un élève à réviser et à trouver sa méthode de travail.",
    icon: PhBookOpen,
    color: "green",
  },
];
</script>

<template>
  <div id="accueil" class="home">
    <header class="site-header">
      <nav class="shell header-layout" aria-label="Navigation principale">
        <a class="brand" href="#accueil">
          <SiteBrand />
        </a>
        <div class="section-links">
          <a href="#missions" class="inline-flex items-center gap-2"><PhBriefcase aria-hidden="true" /> Les missions</a>
          <a href="#particulier" class="inline-flex items-center gap-2"><PhHandHeart aria-hidden="true" /> Pour les particuliers</a>
          <RouterLink :to="{ name: 'students' }" class="inline-flex items-center gap-2"><PhUsersThree aria-hidden="true" /> Profils étudiants</RouterLink>
        </div>
        <RouterLink
          class="action account-action"
          :to="{ name: sessionStore.session ? 'profile' : 'login' }"
        >
          <component :is="sessionStore.session ? PhUserCircle : PhSignIn" class="size-5 shrink-0" aria-hidden="true" />
          {{ sessionStore.session ? "Mon profil" : "Se connecter" }}
        </RouterLink>
      </nav>
    </header>

    <main>
      <section class="shell hero page-banner" aria-labelledby="hero-title">
        <div class="hero-copy">
          <h1 id="hero-title">Des missions à ton <strong>rythme.</strong></h1>
          <p>
            Quelques heures en boutique, à un événement ou pour aider un élève.
            Gagne un revenu à côté des cours et découvre de nouvelles
            expériences.
          </p>
          <div class="hero-actions">
            <a class="action primary-action" href="#missions"
              >Explorer les missions <PhArrowRight class="size-5 shrink-0" aria-hidden="true" /></a
            >
            <a class="action secondary-action" href="#particulier"
              ><PhHandHeart class="size-5 shrink-0" aria-hidden="true" /> J’ai besoin d’aide</a
            >
          </div>
        </div>
        <div class="hero-visual">
          <img
            :src="heroImage"
            alt="Deux étudiants installent des livres sur le comptoir d’une librairie."
            fetchpriority="high"
            width="1200"
            height="800"
          />
        </div>
      </section>

      <section id="missions" class="missions" aria-labelledby="missions-title">
        <div class="shell">
          <h2 id="missions-title">Des idées de missions</h2>
          <ul class="mission-grid" role="list">
            <li
              v-for="example in examples"
              :key="example.title"
              class="mission-card"
              :class="example.color"
            >
              <span class="mission-icon" aria-hidden="true"><component :is="example.icon" :size="28" /></span>
              <p class="category">{{ example.category }}</p>
              <h3 class="text-mission-title">{{ example.title }}</h3>
              <p>{{ example.description }}</p>
            </li>
          </ul>
        </div>
      </section>

      <section
        id="particulier"
        class="shell help-section"
        aria-labelledby="help-title"
      >
        <div class="help-panel">
          <h2 id="help-title">Besoin d’un coup de main&nbsp;?</h2>
          <p>
            Vous organisez un événement ou cherchez de l’aide pour les devoirs
            de votre enfant&nbsp;? Pour préparer une mission, précisez la tâche,
            le lieu, les horaires et la rémunération.
          </p>
          <RouterLink class="action secondary-action" :to="{ name: 'students' }"><PhUsersThree class="size-5 shrink-0" aria-hidden="true" /> Voir les profils étudiants</RouterLink>
        </div>
      </section>
    </main>

    <footer class="shell site-footer">
      <a class="brand" href="#accueil">
        <SiteBrand />
      </a>
      <a href="#missions">Les missions</a>
    </footer>
  </div>
</template>

<style scoped>
.home {
  --ink: #201936;
  --muted: #514a61;
  --purple: var(--color-violet-700);
  --paper: #fffcf6;
  min-height: 100vh;
  background: var(--paper);
  color: var(--ink);
  font-family: "DM Sans", "Segoe UI", sans-serif;
}

.shell {
  width: min(100% - 3rem, 76rem);
  margin-inline: auto;
}

.site-header {
  border-bottom: 1px solid #e8e1eb;
}

.header-layout,
.site-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 5rem;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  font-weight: 850;
  letter-spacing: -0.035em;
}

.section-links,
.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.section-links {
  gap: clamp(1rem, 3vw, 2.5rem);
}
.section-links a,
.site-footer > a:last-child {
  color: var(--muted);
  font-weight: 650;
}
.section-links a:hover,
.site-footer a:hover {
  color: var(--purple);
}

.section-links a,
.site-footer a {
  transition: color var(--app-hover-duration) ease-out;
}

.action {
  gap: 0.5rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 3rem;
  padding: 0.65rem 1.15rem;
  border: 1px solid transparent;
  border-radius: 0.85rem;
  font-weight: 750;
  text-align: center;
  transition:
    background-color var(--app-hover-duration) ease-out,
    color var(--app-hover-duration) ease-out;
}

.account-action,
.primary-action {
  background: var(--purple);
  color: white;
}
.account-action:hover,
.primary-action:hover {
  background: var(--color-violet-800);
}
.secondary-action {
  border-color: #c9bddc;
}
.secondary-action:hover {
  background: #eee6fa;
}

.home a:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 4px;
}

.home a.action:focus-visible {
  outline-color: var(--purple);
}

.hero {
  display: grid;
  grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
  align-items: center;
  gap: clamp(1.5rem, 4vw, 4rem);
  margin-block: clamp(1rem, 3vw, 2.5rem);
  padding: clamp(1rem, 4vw, 3.5rem);
}

.hero h1 {
  max-width: 12ch;
  color: #281748;
  font-size: clamp(3.2rem, 6vw, 5.75rem);
  font-weight: 850;
  letter-spacing: -0.085em;
  line-height: 0.99;
}

.hero h1 strong {
  color: var(--purple);
  font-weight: inherit;
}

.hero-copy > p {
  max-width: 34ch;
  margin-block: 1.4rem 1.75rem;
  color: var(--muted);
  font-size: clamp(1.05rem, 1.5vw, 1.2rem);
  line-height: 1.6;
}

.hero-visual {
  overflow: hidden;
  aspect-ratio: 5 / 4;
  border-radius: clamp(1.25rem, 3vw, 2.5rem);
  background: #e5d7f5;
}

.hero-visual img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.missions {
  background: #f2ecfa;
  padding-block: clamp(2.75rem, 6vw, 5.5rem);
}

.home h2 {
  font-size: clamp(2.1rem, 4vw, 3.65rem);
  font-weight: 820;
  letter-spacing: -0.065em;
  line-height: 1.05;
}

.mission-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1.75rem;
}

.mission-card {
  padding: clamp(1.3rem, 3vw, 2rem);
  border: 1px solid #20193612;
  border-radius: 1.3rem;
}

.lavender {
  background: #faf6ff;
}
.peach {
  background: #fff0e3;
}
.green {
  background: #eff5dd;
}

.mission-icon {
  display: grid;
  place-items: center;
  width: 3.25rem;
  height: 3.25rem;
  margin-bottom: 1.5rem;
  border-radius: 0.9rem;
  background: #ffffffb5;
  font-size: 1.5rem;
}

.mission-card .category {
  font-size: 0.9rem;
  font-weight: 750;
  color: var(--purple);
}
.mission-card h3 {
  margin-block: 0.3rem 0.55rem;
  font-size: 1.4rem;
  font-weight: 800;
  letter-spacing: -0.035em;
}
.mission-card p {
  color: var(--muted);
  line-height: 1.55;
}

.help-section {
  padding-block: clamp(2.75rem, 6vw, 5.5rem);
}

.help-panel {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: center;
  gap: 1.25rem 3rem;
  padding: clamp(2rem, 5vw, 4rem);
  border-radius: 1.65rem;
  background: #29203f;
  color: white;
}

.help-panel p {
  max-width: 46ch;
  color: #eee5fa;
  font-size: 1.1rem;
  line-height: 1.65;
}
.help-panel .action {
  justify-self: start;
}
.site-footer {
  border-top: 1px solid #e8e1eb;
}

@media (max-width: 52rem) {
  .section-links {
    display: none;
  }
  .hero {
    grid-template-columns: 1fr;
  }
  .hero h1 {
    max-width: 14ch;
  }
  .hero-visual {
    aspect-ratio: 16 / 10;
  }
  .mission-grid,
  .help-panel {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 26rem) {
  .shell {
    width: calc(100% - 2rem);
  }
  .header-layout {
    gap: 0.5rem;
  }
  .brand {
    gap: 0.4rem;
    font-size: 0.92rem;
  }
  .account-action {
    padding-inline: 0.65rem;
    font-size: 0.9rem;
  }
}

</style>
