<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  PhArrowRight, PhArrowsClockwise, PhCaretLeft, PhCheckCircle, PhClock, PhFileText,
  PhFingerprint, PhGraduationCap, PhIdentificationCard, PhLockKey, PhMagnifyingGlass,
  PhShieldCheck, PhSignOut, PhTray, PhX,
} from "@phosphor-icons/vue";
import { ApiError, labels, login, logout, request, type Page, type Verification } from "./api";
import Review from "./Review.vue";

const filters = [
  ["MANUAL_REVIEW", "À examiner"], ["VERIFIED", "Validées"], ["REJECTED", "Refusées"], ["ALL", "Toutes"],
] as const;
const email = ref("");
const password = ref("");
const admin = ref("");
const status = ref("MANUAL_REVIEW");
const search = ref("");
const rows = ref<Verification[]>([]);
const selected = ref<number>();
const current = computed(() => rows.value.find(r => r.id === selected.value));
const total = ref(0);
const cursor = ref<string | null>(null);
const loading = ref(false);
const saving = ref(false);
const error = ref("");
const success = ref("");
const mobileDetail = ref(false);
const narrowScreen = window.matchMedia("(max-width: 840px)");
const mobile = ref(narrowScreen.matches);
function resize() { mobile.value = narrowScreen.matches; }
const date = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
let version = 0;
let timer: ReturnType<typeof setTimeout>;
let controller: AbortController | undefined;

function disconnect() {
  version++;
  clearTimeout(timer);
  controller?.abort();
  logout();
  admin.value = email.value = password.value = search.value = success.value = error.value = "";
  rows.value = [];
  status.value = "MANUAL_REVIEW";
  selected.value = undefined;
  mobileDetail.value = loading.value = saving.value = false;
}

function fail(e: unknown) {
  if (e instanceof DOMException && e.name === "AbortError") return;
  if (e instanceof ApiError && [401, 403].includes(e.status)) disconnect();
  error.value = e instanceof ApiError ? e.message : "Connexion au serveur impossible. Réessayez.";
}

async function connect() {
  error.value = "";
  loading.value = true;
  try {
    await login(email.value.trim(), password.value);
    await load();
  } catch (e) { fail(e); }
  finally { password.value = ""; loading.value = false; }
}

async function load(more = false) {
  clearTimeout(timer);
  controller?.abort();
  controller = new AbortController();
  const token = ++version;
  loading.value = true;
  error.value = "";
  const params = new URLSearchParams({ status: status.value, q: search.value.trim() });
  if (more && cursor.value) params.set("cursor", cursor.value);
  try {
    const response = await request("?" + params, { signal: controller.signal });
    const data: Page = await response.json();
    if (token !== version) return;
    admin.value = data.admin.name;
    total.value = data.total;
    cursor.value = data.nextCursor;
    rows.value = more ? [...rows.value, ...data.items] : data.items;
    if (!current.value) selected.value = rows.value[0]?.id;
  } catch (e) {
    if (token === version) fail(e);
  } finally { if (token === version) loading.value = false; }
}

watch([search, status], ([, filter], [, previous]) => {
  if (!admin.value) return;
  clearTimeout(timer);
  version++;
  controller?.abort();
  rows.value = [];
  cursor.value = null;
  selected.value = undefined;
  mobileDetail.value = false;
  success.value = "";
  loading.value = true;
  timer = setTimeout(() => load(), filter === previous ? 250 : 0);
});

function finished(message: string) {
  success.value = message;
  rows.value = rows.value.filter(item => item.id !== selected.value);
  selected.value = undefined;
  mobileDetail.value = false;
  void load();
}

onMounted(() => narrowScreen.addEventListener("change", resize));
onUnmounted(() => {
  narrowScreen.removeEventListener("change", resize);
  disconnect();
});
</script>

<template>
  <header>
    <div class="brand"><span class="mark"><PhGraduationCap weight="fill" /></span>LeJobEtudiant <small>CRM</small></div>
    <div v-if="admin" class="user"><span>{{ admin }}</span><button aria-label="Déconnexion" title="Déconnexion" :disabled="saving" @click="disconnect"><PhSignOut /></button></div>
    <span v-else class="private"><PhLockKey /> Espace privé</span>
  </header>

  <main v-if="!admin" class="login">
    <section class="intro">
      <div class="art" aria-hidden="true">
        <div class="paper"><PhFileText weight="duotone" /><i></i><i></i></div>
        <div class="identity"><PhFingerprint /><div><i></i><i></i><i></i></div></div>
        <PhShieldCheck weight="fill" class="shield" />
      </div>
      <h1>Vérification des<br>comptes étudiants</h1>
      <p>Consultez les justificatifs et répondez aux demandes de vérification manuelle.</p>
    </section>
    <form class="signin" @submit.prevent="connect">
      <div class="eyebrow"><PhIdentificationCard /> Administration</div>
      <h2>Se connecter</h2>
      <p>Utilisez votre compte LeJobEtudiant autorisé.</p>
      <label>Adresse e-mail<input v-model="email" type="email" required autocomplete="username" placeholder="nom@exemple.fr"></label>
      <label>Mot de passe<input v-model="password" type="password" required autocomplete="current-password"></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="loading">{{ loading ? "Connexion…" : "Accéder au CRM" }} <PhArrowRight /></button>
    </form>
  </main>

  <main v-else class="dashboard" :class="{ detail: mobileDetail }">
    <div class="title">
      <h1>Vérifications</h1>
      <button class="outline" :disabled="loading || saving" @click="load()"><PhArrowsClockwise /> Actualiser</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status"><PhCheckCircle /> {{ success }} <button aria-label="Fermer" @click="success = ''"><PhX /></button></p>
    <div class="workspace">
      <section class="queue">
        <div class="tools">
          <div class="line"><h2>Demandes <span class="number">{{ total }}</span></h2>
            <select v-model="status" aria-label="Filtrer par statut" :disabled="saving">
              <option v-for="[key, text] in filters" :key="key" :value="key">{{ text }}</option>
            </select>
          </div>
          <label class="search"><PhMagnifyingGlass /><input v-model="search" maxlength="100" type="search" placeholder="Nom, e-mail ou n° de dossier" aria-label="Rechercher une demande" :disabled="saving"></label>
        </div>
        <div class="list" :aria-busy="loading">
          <button v-for="row in rows" :key="row.id" class="entry" :aria-current="row.id === selected" :disabled="saving"
            @click="selected = row.id; mobileDetail = true; success = ''">
            <span class="avatar">{{ row.firstName?.[0] }}{{ row.lastName?.[0] }}</span>
            <span><strong>{{ row.firstName }} {{ row.lastName }}</strong>
              <small>#{{ row.id }} · {{ date.format(new Date(row.createdAt)) }}</small>
              <small v-if="status === 'ALL'">{{ labels[row.status] }}</small>
            </span>
            <PhClock v-if="row.actionable" />
          </button>
          <p v-if="loading" class="center" role="status">Chargement…</p>
          <p v-else-if="!rows.length" class="center">Aucune demande trouvée.</p>
          <button v-else-if="cursor" class="more" @click="load(true)">Charger la suite</button>
        </div>
      </section>
      <section class="detail-pane">
        <button class="back" :disabled="saving" @click="mobileDetail = false"><PhCaretLeft /> Demandes</button>
        <Review v-if="current && (!mobile || mobileDetail || saving)" :key="current.id" :item="current" @done="finished" @expired="fail" @busy="saving = $event" />
        <div v-else class="empty"><PhTray weight="duotone" /><h2>{{ loading ? "Chargement…" : "Aucun dossier à afficher" }}</h2>
          <p v-if="!loading">Consultez un autre statut ou actualisez les demandes.</p></div>
      </section>
    </div>
  </main>
</template>
