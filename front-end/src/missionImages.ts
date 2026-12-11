import { computed, ref, watch, type Ref } from "vue";
import { useSessionStore } from "./stores/session";

export type MissionImage = {
  id: string;
  position: number;
  url: string;
};

export function useMissionCover(
  missionId: Readonly<Ref<string | number | undefined>>,
  images?: Readonly<Ref<MissionImage[] | undefined>>,
) {
  const session = useSessionStore();
  const fetched = ref<MissionImage[]>();
  const known = () => images?.value;
  watch([missionId, known, () => session.session], async ([id, currentImages, account], _, onCleanup) => {
    fetched.value = undefined;
    if (!id || currentImages || !account) return;
    const request = new AbortController();
    onCleanup(() => request.abort());
    try {
      const response = await session.fetchAuthenticated(`api/mission/${encodeURIComponent(id)}`, { signal: request.signal });
      if (!response?.ok) return;
      const mission: { images?: MissionImage[] } = await response.json();
      if (!request.signal.aborted) fetched.value = mission.images;
    } catch {
      // The category image remains available when the mission photo cannot be fetched.
    }
  }, { immediate: true, flush: "sync" });
  return computed(() => {
    const covers = known() ?? fetched.value;
    return (covers?.find(({ position }) => position === 0) ?? covers?.[0])?.url;
  });
}

export const MAX_MISSION_IMAGES = 3;
export const MAX_MISSION_IMAGE_BYTES = 5 * 1024 * 1024;
export const missionImageTypes = ["image/jpeg", "image/png", "image/webp"];

export function missionImageFormData(files: File[], fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const file of files) form.append("images", file);
  return form;
}

export function missionImageError(status: number) {
  if (status === 413) return "Chaque image peut peser au maximum 5 Mo.";
  if (status === 415) return "Choisis des images JPEG, PNG ou WEBP valides.";
  if (status === 409) return "La mission a atteint la limite de 3 images. Vérifie les images enregistrées.";
  if (status === 404) return "La mission ou l’image n’est plus disponible.";
  return "Impossible d’enregistrer les images. Réessaie.";
}
