<script setup lang="ts">
import { PhArrowsClockwise, PhCaretLeft, PhCaretRight, PhChatCircleDots, PhPaperPlaneRight, PhShareNetwork } from "@phosphor-icons/vue";
import { ref, useId, watch } from "vue";
import { useRouter } from "vue-router";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import Select from "primevue/select";
import Textarea from "primevue/textarea";
import { useToast } from "primevue/usetoast";
import { useMessagingSocket } from "../messaging";
import { Routes } from "../router";
import { useSessionStore } from "../stores/session";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";

type MissionOption = { id: number; title: string; categoryId?: number | null };
const props = defineProps<{
  mission?: MissionOption;
  recipientId: string | number;
  recipientName?: string | null;
  share?: boolean;
  conversationId?: string;
}>();
const router = useRouter();
const toast = useToast();
const session = useSessionStore();
const { connected, connectionError, connect, close, request } = useMessagingSocket();
const open = ref(false);
const sending = ref(false);
const draft = ref("");
const error = ref("");
const page = ref(1);
const options = ref<MissionOption[]>();
const nextPage = ref(false);
const missionId = ref<number>();
const missionError = ref("");
const formId = useId();
const emit = defineEmits<{ started: [conversationId: string] }>();
const buttonLabel = props.share ? "Proposer une mission" : "Envoyer un message";

watch([open, page, () => props.recipientId], async ([visible, currentPage], _, onCleanup) => {
  if (!visible || props.mission) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  options.value = undefined;
  missionId.value = undefined;
  missionError.value = "";
  try {
    const response = await session.fetchAuthenticated(`api/mission/me?page=${currentPage}`, { signal: controller.signal });
    if (!response?.ok) throw new Error();
    const data: { missions: MissionOption[]; totalRecords: number; pageSize: number } = await response.json();
    if (controller.signal.aborted) return;
    options.value = data.missions;
    nextPage.value = currentPage * data.pageSize < data.totalRecords;
  } catch {
    if (!controller.signal.aborted) missionError.value = "Impossible de charger tes missions.";
  }
});

watch(open, (visible) => {
  if (!visible) close();
});

function show() {
  if (!props.share && props.conversationId) {
    void router.push({ name: Routes.MESSAGES.name, query: { conversation: props.conversationId } });
    return;
  }
  draft.value = "";
  error.value = "";
  page.value = 1;
  missionId.value = props.mission?.id;
  open.value = true;
  connect();
}

async function submit() {
  const id = missionId.value;
  const content = draft.value.trim();
  if (!id || sending.value || !connected.value || (!props.share && !content)) return;
  sending.value = true;
  error.value = "";
  try {
    const { conversation } = await request("conversation:start", {
      missionId: String(id),
      recipientId: String(props.recipientId),
      content: content || undefined,
    });
    emit("started", conversation.id);
    open.value = false;
    toast.add({
      group: "messaging",
      severity: "success",
      summary: props.share ? "Mission envoyée" : "Message envoyé",
      life: 3500,
    });
  } catch {
    error.value = "L’envoi n’a pas pu être confirmé. Consulte ta messagerie avant de réessayer.";
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <Button
    :label="share && mission ? 'Partager la mission' : conversationId ? 'Conversation' : buttonLabel"
    size="small" outlined @click="show"
  >
    <template #icon><PhShareNetwork v-if="share" class="size-4 shrink-0" aria-hidden="true" /><PhChatCircleDots v-else class="size-4 shrink-0" aria-hidden="true" /></template>
  </Button>
  <Dialog
    v-model:visible="open" :header="share ? buttonLabel : 'Premier message à l’auteur'" modal
    class="w-[min(94vw,30rem)]" :closable="!sending" :close-on-escape="!sending"
  >
    <form class="grid gap-3" @submit.prevent="submit">
      <p v-if="recipientName" class="text-sm text-slate-600">À {{ recipientName }}</p>
      <p v-if="mission" class="break-words font-semibold">{{ mission.title }}</p>
      <MissionCategoryLabel v-if="mission" :category-id="mission.categoryId" />
      <template v-else>
        <Message v-if="missionError" severity="error">{{ missionError }}</Message>
        <p v-else-if="!options" role="status">Chargement de tes missions…</p>
        <p v-else-if="!options.length">Tu dois d’abord publier une mission.</p>
        <template v-else>
          <label :for="`${formId}-mission`" class="text-sm font-semibold">Mission à partager</label>
          <Select
            :input-id="`${formId}-mission`" v-model="missionId" :options="options"
            option-label="title" option-value="id" placeholder="Choisis une mission" :disabled="sending"
          >
            <template #option="{ option }">
              <span class="grid gap-1">
                <span>{{ option.title }}</span>
                <MissionCategoryLabel :category-id="option.categoryId" />
              </span>
            </template>
          </Select>
          <div v-if="page > 1 || nextPage" class="flex gap-2">
            <Button label="Précédentes" size="small" text :disabled="page === 1 || sending" @click="page--">
              <template #icon><PhCaretLeft class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
            <Button label="Suivantes" size="small" text :disabled="!nextPage || sending" @click="page++">
              <template #icon><PhCaretRight class="size-4 shrink-0" aria-hidden="true" /></template>
            </Button>
          </div>
        </template>
      </template>
      <label :for="`${formId}-text`" class="text-sm font-semibold">{{ share ? "Message (facultatif)" : "Premier message" }}</label>
      <Textarea :id="`${formId}-text`" v-model="draft" rows="3" maxlength="4000" :required="!share" :disabled="sending" />
      <Message v-if="connectionError || error" severity="error">{{ connectionError || error }}</Message>
      <p v-else-if="!connected" role="status" class="text-sm text-slate-600">Connexion à la messagerie…</p>
      <div class="flex flex-wrap justify-end gap-2">
        <Button v-if="connectionError" label="Reconnecter" outlined size="small" @click="connect">
          <template #icon><PhArrowsClockwise class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
        <Button
          type="submit" :label="share ? 'Envoyer la mission' : 'Envoyer le message'" size="small"
          :loading="sending" :disabled="!connected || !missionId || (!share && !draft.trim())"
        >
          <template #icon><PhPaperPlaneRight class="size-4 shrink-0" aria-hidden="true" /></template>
        </Button>
      </div>
    </form>
  </Dialog>
</template>
