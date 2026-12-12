<script setup lang="ts">
import { PhArrowsClockwise, PhCaretLeft, PhCaretRight, PhChatCircleDots, PhPaperPlaneRight, PhShareNetwork } from "@phosphor-icons/vue";
import { computed, ref, useId, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import Select from "primevue/select";
import { useToast } from "primevue/usetoast";
import { useMessagingSocket } from "../messaging";
import { useMissionCover, type MissionImage } from "../missionImages";
import { missionFeedFilterQuery, readMissionFeedFilters } from "../missionFeedFilters";
import { Routes } from "../router";
import { useSessionStore } from "../stores/session";
import MissionCategoryLabel from "./MissionCategoryLabel.vue";
import ConversationMissionHeader from "./ConversationMissionHeader.vue";
import MessageInput from "./MessageInput.vue";
import PublicStudentAvatar from "./PublicStudentAvatar.vue";

type MissionOption = { id: number; title: string; categoryId?: number | null; images?: MissionImage[] };
const props = defineProps<{
  mission?: MissionOption;
  recipientId: string | number;
  recipientName?: string | null;
  recipientAvatarUrl?: string | null;
  share?: boolean;
  conversationId?: string;
}>();
const router = useRouter();
const route = useRoute();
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
let confirmedSend: { summary: string; detail?: string } | undefined;
const formId = useId();
const emit = defineEmits<{ started: [conversationId: string] }>();
const buttonLabel = props.share ? "Proposer une mission" : "Contacter";
const recipientLabel = computed(() => props.recipientName?.trim() || (props.share ? "Destinataire" : "Auteur de la mission"));
const selectedMission = computed(() => props.mission ?? options.value?.find(({ id }) => id === missionId.value));
const missionLink = computed(() => {
  if (!selectedMission.value) return;
  const sameDetail = route.name === Routes.MISSION_DETAILS.name
    && String(route.params.id) === String(selectedMission.value.id);
  return {
    name: Routes.MISSION_DETAILS.name,
    params: { id: selectedMission.value.id },
    query: sameDetail ? route.query : route.name === Routes.MISSIONS.name
      ? { ...missionFeedFilterQuery(readMissionFeedFilters(route.query)), fromFeed: "1" }
      : { conversation: props.conversationId || undefined },
  };
});
const missionCover = useMissionCover(
  computed(() => open.value ? selectedMission.value?.id : undefined),
  computed(() => selectedMission.value?.images),
);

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
  draft.value = props.share ? "" : "Bonjour ! Est-ce que la mission est toujours disponible ? Elle m’intéresse beaucoup et je suis motivé pour la réaliser. Je serais ravi d’en discuter avec vous. Merci !";
  error.value = "";
  page.value = 1;
  missionId.value = props.mission?.id;
  open.value = true;
  connect();
}

function followMission(event: MouseEvent) {
  if (!event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !sending.value) {
    open.value = false;
  }
}

function showConfirmation() {
  if (!confirmedSend) return;
  toast.add({ ...confirmedSend, group: "messaging", severity: "success", life: 5000 });
  confirmedSend = undefined;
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
    confirmedSend = {
      summary: props.share ? "Mission envoyée" : "Message envoyé",
      detail: props.share ? undefined : props.recipientName?.trim()
        ? `Ton message a bien été envoyé à ${props.recipientName.trim()}.`
        : "Ton message a bien été envoyé.",
    };
    emit("started", conversation.id);
    open.value = false;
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
    v-model:visible="open" :aria-label="recipientLabel" modal
    class="w-[min(94vw,30rem)]" :closable="!sending" :close-on-escape="!sending"
    @after-hide="showConfirmation"
  >
    <template #header>
      <div class="flex min-w-0 items-center gap-3">
        <PublicStudentAvatar :name="recipientLabel" :url="recipientAvatarUrl ?? null" class="size-11 text-sm" />
        <h2 tabindex="-1" autofocus class="min-w-0 wrap-anywhere text-lg font-bold text-slate-950 focus:outline-none">
          {{ recipientLabel }}
        </h2>
      </div>
    </template>
    <form class="grid gap-4" @submit.prevent="submit">
      <template v-if="!mission">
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
                <span class="text-mission-title">{{ option.title }}</span>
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
      <ConversationMissionHeader
        v-if="selectedMission" :title="selectedMission.title"
        :category-id="selectedMission.categoryId" :image-url="missionCover" :to="sending ? undefined : missionLink"
        @click="followMission"
      />
      <MessageInput v-model="draft" :label="share ? 'Message facultatif' : 'Ton message'" :disabled="sending" />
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
