<script setup lang="ts">
import { ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import Button from "primevue/button";
import Card from "primevue/card";
import Message from "primevue/message";
import { useSessionStore } from "./stores/session";

const props = defineProps<{ embedded?: boolean }>();

const sessionStore = useSessionStore();
const router = useRouter();
const submitting = ref(false);
const error = ref("");
const needsStudentSession = ref(false);
const result = ref<{ verificationId: number; status: string; message: string | null }>();
const loginRoute = { name: "login", query: { redirect: "student-verification" } };
const maxFileSize = 5 * 1024 * 1024;
const statuses: Record<string, { label: string; severity: "success" | "warn" | "error" | "info" }> = {
  VERIFIED: { label: "Identité vérifiée", severity: "success" },
  REJECTED: { label: "Demande refusée", severity: "error" },
  MANUAL_REVIEW: { label: "Vérification manuelle requise", severity: "warn" },
  RESUBMISSION_REQUIRED: { label: "Nouvelles pièces demandées", severity: "warn" },
  TECHNICAL_ERROR: { label: "Erreur de traitement", severity: "error" },
  PENDING: { label: "Demande en attente", severity: "info" },
  PROCESSING: { label: "Vérification en cours", severity: "info" },
  AUTO_CHECK_PASSED: { label: "Contrôles automatiques terminés", severity: "info" },
};

function changeAccount() {
  sessionStore.signOut();
  return router.push(props.embedded
    ? { name: "login", query: { redirect: "profile" } }
    : loginRoute);
}

async function submit(event: Event) {
  if (submitting.value || sessionStore.session?.role !== "student") return;
  const form = event.currentTarget as HTMLFormElement;
  const fields = new FormData(form);
  const front = fields.get("identity-front");
  const back = fields.get("identity-back");
  const certificate = fields.get("certificate");

  error.value = "";
  needsStudentSession.value = false;
  result.value = undefined;

  const imageExtension = /\.(jpe?g|png)$/i;
  if (!(front instanceof File) || !imageExtension.test(front.name)) {
    error.value = "Sélectionne une image du recto au format JPG, JPEG ou PNG.";
    return;
  }
  const images = [front];
  if (back instanceof File && back.name) {
    if (!imageExtension.test(back.name)) {
      error.value = "Sélectionne une image du verso au format JPG, JPEG ou PNG.";
      return;
    }
    images.push(back);
  }
  if (!(certificate instanceof File) || !/\.pdf$/i.test(certificate.name)) {
    error.value = "Sélectionne un certificat de scolarité au format PDF.";
    return;
  }
  const files = [...images, certificate];
  if (files.some((file) => file.size === 0 || file.size > maxFileSize)) {
    error.value = "Chaque fichier doit contenir des données et peser au maximum 5 Mo.";
    return;
  }
  const body = new FormData();
  for (const file of files) body.append("files", file);

  submitting.value = true;
  try {
    const response = await fetch(import.meta.env.BASE_URL + "api/students/verify/identity", {
      method: "POST",
      headers: { Authorization: "Bearer " + sessionStore.session.accessToken },
      body,
    });
    if (response.status === 401 || response.status === 403) {
      needsStudentSession.value = true;
      error.value = "Connecte-toi avec un compte étudiant valide pour envoyer tes pièces.";
      return;
    }

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      error.value = typeof data?.message === "string"
        ? data.message
        : "L’envoi des pièces a échoué. Réessaie dans un instant.";
      return;
    }
    if (typeof data?.verificationId !== "number" || typeof data.status !== "string") {
      error.value = "Le serveur n’a pas renvoyé de résultat de vérification.";
      return;
    }

    result.value = {
      verificationId: data.verificationId,
      status: data.status,
      message: typeof data.message === "string" ? data.message : null,
    };
    form.reset();
  } catch {
    error.value = "Le service de vérification est indisponible pour le moment.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <component
    :is="embedded ? 'section' : 'main'"
    :class="{ 'min-h-screen bg-violet-50 px-5 py-10 text-slate-900 sm:py-16': !embedded }"
    aria-labelledby="student-verification-title"
  >
    <div class="mx-auto max-w-2xl">
      <RouterLink v-if="!embedded" class="mb-6 inline-block font-semibold text-violet-800 hover:underline" to="/">
        ← Retour à l’accueil
      </RouterLink>

      <Card>
        <template #title>
          <component :is="embedded ? 'h2' : 'h1'" id="student-verification-title" class="text-2xl font-bold">
            Vérification étudiante
          </component>
        </template>
        <template #content>
          <div v-if="!sessionStore.session" class="grid justify-items-start gap-4">
            <p>Connecte-toi à ton compte étudiant pour envoyer tes pièces justificatives.</p>
            <Button :as="RouterLink" :pt="{ root: { to: loginRoute } }" label="Se connecter" />
          </div>

          <div v-else-if="sessionStore.session.role !== 'student'" class="grid justify-items-start gap-4">
            <Message severity="warn">La vérification est réservée aux comptes étudiants.</Message>
            <Button
              label="Se connecter avec un compte étudiant"
              outlined
              :pt="{ root: { onClick: changeAccount } }"
            />
          </div>

          <template v-else>
            <p class="mb-6 text-slate-700">Envoie ta pièce d’identité et ton certificat de scolarité.</p>
            <form class="grid gap-5" :aria-busy="submitting" @submit.prevent="submit">
              <div class="grid gap-2 rounded-xl border border-violet-100 bg-violet-50/50 p-4">
                <label class="font-semibold" for="verification-identity-front">Pièce d’identité — recto</label>
                <p id="verification-identity-hint" class="text-sm text-slate-600">
                  JPG, JPEG ou PNG. 5 Mo maximum par image.
                </p>
                <input
                  id="verification-identity-front"
                  class="w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-violet-100 file:px-3 file:py-2 file:font-semibold file:text-violet-900"
                  name="identity-front"
                  type="file"
                  accept=".jpg,.jpeg,.png"
                  aria-describedby="verification-identity-hint"
                  :disabled="submitting"
                  required
                />
                <label class="mt-2 font-semibold" for="verification-identity-back">Pièce d’identité — verso (facultatif)</label>
                <input
                  id="verification-identity-back"
                  class="w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-violet-100 file:px-3 file:py-2 file:font-semibold file:text-violet-900"
                  name="identity-back"
                  type="file"
                  accept=".jpg,.jpeg,.png"
                  aria-describedby="verification-identity-hint"
                  :disabled="submitting"
                />
              </div>

              <div class="grid gap-2 rounded-xl border border-violet-100 bg-violet-50/50 p-4">
                <label class="font-semibold" for="verification-certificate">Certificat de scolarité</label>
                <p id="verification-certificate-hint" class="text-sm text-slate-600">
                  Un PDF de moins de trois mois. 5 Mo maximum.
                </p>
                <input
                  id="verification-certificate"
                  class="w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-violet-100 file:px-3 file:py-2 file:font-semibold file:text-violet-900"
                  name="certificate"
                  type="file"
                  accept=".pdf"
                  aria-describedby="verification-certificate-hint"
                  :disabled="submitting"
                  required
                />
              </div>

              <Button
                :pt="{ root: { class: 'justify-self-start', type: 'submit' } }"
                :label="submitting ? 'Vérification en cours…' : 'Envoyer mes pièces'"
                :loading="submitting"
              />
            </form>

            <div v-if="error" class="mt-5 grid justify-items-start gap-3">
              <Message severity="error">{{ error }}</Message>
              <Button
                v-if="needsStudentSession"
                label="Changer de compte"
                outlined
                :pt="{ root: { onClick: changeAccount } }"
              />
            </div>

            <Message v-if="result" class="mt-5" :severity="statuses[result.status]?.severity ?? 'info'">
              <p class="font-semibold">{{ statuses[result.status]?.label ?? result.status }}</p>
              <p v-if="result.message">{{ result.message }}</p>
              <p class="mt-1 text-sm">Demande n° {{ result.verificationId }}</p>
            </Message>
          </template>
        </template>
      </Card>
    </div>
  </component>
</template>
