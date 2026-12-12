<script setup lang="ts">
import { PhArrowLeft, PhIdentificationCard, PhSignIn, PhUploadSimple } from "@phosphor-icons/vue";
import { ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import Button from "primevue/button";
import Card from "primevue/card";
import Message from "primevue/message";
import ToggleSwitch from "primevue/toggleswitch";
import PageHeader from "./components/PageHeader.vue";
import { useSessionStore } from "./stores/session";
import { manualReviewMessage } from "./stores/notifications";

const props = defineProps<{ embedded?: boolean; status?: string | null }>();
const emit = defineEmits<{ submitted: [status: string] }>();

const sessionStore = useSessionStore();
const router = useRouter();
const submitting = ref(false);
const nonStudent = ref(false);
const error = ref("");
const needsSession = ref(false);
const result = ref<{ verificationId: number; status: string; message: string | null }>();
const loginRoute = { name: "login", query: { redirect: "student-verification" } };
const maxFileSize = 5 * 1024 * 1024;
const statuses: Record<string, { label: string; severity: "success" | "warn" | "error" | "info" }> = {
  VERIFIED: { label: "Identité vérifiée", severity: "success" },
  REJECTED: { label: "Demande refusée", severity: "error" },
  MANUAL_REVIEW: { label: manualReviewMessage, severity: "info" },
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
  if (submitting.value || !sessionStore.session) return;
  if (props.embedded && props.status !== null && props.status !== "REJECTED") return;
  const form = event.currentTarget as HTMLFormElement;
  const fields = new FormData(form);
  const front = fields.get("identity-front");
  const back = fields.get("identity-back");
  const certificate = fields.get("certificate");

  error.value = "";
  needsSession.value = false;
  result.value = undefined;

  const imageExtension = /\.(jpe?g|png)$/i;
  if (!(front instanceof File) || !imageExtension.test(front.name)) {
    error.value = "Sélectionne une image du recto au format JPG, JPEG ou PNG.";
    return;
  }
  if (!(back instanceof File) || !imageExtension.test(back.name)) {
    error.value = "Sélectionne une image du verso au format JPG, JPEG ou PNG.";
    return;
  }
  const files = [front, back];
  if (!nonStudent.value && certificate instanceof File && certificate.name) {
    if (!/\.pdf$/i.test(certificate.name)) {
      error.value = "Sélectionne un certificat de scolarité au format PDF.";
      return;
    }
    files.push(certificate);
  }
  if (files.some((file) => file.size === 0 || file.size > maxFileSize)) {
    error.value = "Chaque fichier doit contenir des données et peser au maximum 5 Mo.";
    return;
  }
  const body = new FormData();
  for (const file of files) body.append("files", file);

  submitting.value = true;
  try {
    const response = await sessionStore.fetchAuthenticated("api/students/verify/identity", {
      method: "POST",
      body,
    });
    if (!response) return;
    if (response.status === 401 || response.status === 403) {
      needsSession.value = true;
      error.value = "Reconnecte-toi pour envoyer tes pièces.";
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
    emit("submitted", result.value.status);
  } catch {
    error.value = "Le service de vérification est indisponible pour le moment.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <component :is="embedded ? 'section' : 'main'"
    :class="{ 'min-h-screen bg-violet-50 px-5 py-10 text-slate-900 sm:py-16': !embedded }"
    aria-labelledby="student-verification-title">
    <div class="mx-auto max-w-2xl">
      <RouterLink v-if="!embedded"
        class="mb-6 inline-flex items-center gap-2 font-semibold text-violet-800 hover:underline" to="/">
        <PhArrowLeft class="size-4 shrink-0" aria-hidden="true" /> Retour à l’accueil
      </RouterLink>

      <PageHeader
        v-if="!embedded" title="Vérification du compte" title-id="student-verification-title"
        :show-mascot="false" class="mb-4"
      />
      <Card>
        <template v-if="embedded" #title>
          <h2 id="student-verification-title" class="flex items-center gap-2 text-2xl font-bold">Vérification du compte</h2>
        </template>
        <template #content>
          <div v-if="!sessionStore.session" class="grid justify-items-start gap-4">
            <p>Connecte-toi pour envoyer tes pièces justificatives.</p>
            <Button :as="RouterLink" :pt="{ root: { to: loginRoute } }" label="Se connecter">
              <template #icon>
                <PhSignIn class="size-4 shrink-0" aria-hidden="true" />
              </template>
            </Button>
          </div>

          <Message v-else-if="embedded && status && status !== 'REJECTED'"
            :severity="statuses[status]?.severity ?? 'info'">
            <template v-if="['PENDING', 'PROCESSING', 'AUTO_CHECK_PASSED'].includes(status)">
              Ta demande de vérification est en cours de traitement.
            </template>
            <template v-else>{{ statuses[status]?.label ?? 'Statut de la vérification indisponible.' }}</template>
          </Message>

          <template v-else>
            <Message v-if="embedded && status === 'REJECTED'" class="mb-4" severity="warn">
              Ta demande précédente a été refusée. Tu peux envoyer de nouvelles pièces.
            </Message>
            <p class="mb-6 text-slate-700">Le recto et le verso de ta pièce d’identité sont obligatoires. Le certificat
              de scolarité est facultatif.</p>
            <form class="grid gap-5" :aria-busy="submitting" @submit.prevent="submit">
              <div class="grid gap-2 rounded-xl border border-violet-100 bg-violet-50/50 p-4">
                <label class="font-semibold" for="verification-identity-front">Pièce d’identité — recto</label>
                <p id="verification-identity-hint" class="text-sm text-slate-600">
                  JPG, JPEG ou PNG. 5 Mo maximum par image.
                </p>
                <input id="verification-identity-front"
                  class="w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-violet-100 file:px-3 file:py-2 file:font-semibold file:text-violet-900"
                  name="identity-front" type="file" accept=".jpg,.jpeg,.png"
                  aria-describedby="verification-identity-hint" :disabled="submitting" required />
                <label class="mt-2 font-semibold" for="verification-identity-back">Pièce d’identité — verso</label>
                <input id="verification-identity-back"
                  class="w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-violet-100 file:px-3 file:py-2 file:font-semibold file:text-violet-900"
                  name="identity-back" type="file" accept=".jpg,.jpeg,.png"
                  aria-describedby="verification-identity-hint" :disabled="submitting" required />
              </div>

              <div class="grid gap-2 rounded-xl border border-violet-100 bg-violet-50/50 p-4">

                <fieldset :disabled="submitting || nonStudent" class="grid min-w-0 gap-2 rounded-lg"
                  :class="{ 'text-slate-500': nonStudent }">
                  <label class="font-semibold" for="verification-certificate">Certificat de scolarité
                    (facultatif)</label>
                  <p id="verification-certificate-hint" class="text-sm"
                    :class="nonStudent ? 'text-slate-500' : 'text-slate-600'">
                    Un PDF de moins de trois mois. 5 Mo maximum.
                  </p>
                  <input id="verification-certificate"
                    class="w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-violet-100 file:px-3 file:py-2 file:font-semibold file:text-violet-900 disabled:cursor-not-allowed disabled:file:bg-slate-200 disabled:file:text-slate-500"
                    name="certificate" type="file" accept=".pdf" aria-describedby="verification-certificate-hint" />
                </fieldset>
                <div class="flex items-center justify-between gap-3">
                  <label class="font-semibold ml-auto" for="verification-non-student">Je ne suis pas étudiant</label>
                  <ToggleSwitch v-model="nonStudent" input-id="verification-non-student" :disabled="submitting" />
                </div>
              </div>

              <Button :pt="{ root: { class: 'justify-self-start', type: 'submit' } }"
                :label="submitting ? 'Vérification en cours…' : 'Envoyer mes pièces'" :loading="submitting">
                <template #icon>
                  <PhUploadSimple class="size-4 shrink-0" aria-hidden="true" />
                </template>
              </Button>
            </form>

            <div v-if="error" class="mt-5 grid justify-items-start gap-3">
              <Message severity="error">{{ error }}</Message>
              <Button v-if="needsSession" label="Se reconnecter" outlined :pt="{ root: { onClick: changeAccount } }">
                <template #icon>
                  <PhSignIn class="size-4 shrink-0" aria-hidden="true" />
                </template>
              </Button>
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
