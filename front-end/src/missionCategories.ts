import { shallowRef } from "vue";
import movingImage from "./assets/mission-categories-default-images/demenagement.jpg";
import cleaningImage from "./assets/mission-categories-default-images/lavage.png";

export type MissionCategory = { id: number; name: string };
export const missionCategories = shallowRef<MissionCategory[]>();
let pending: Promise<void> | undefined;

export function loadMissionCategories() {
  if (missionCategories.value) return Promise.resolve();
  return pending ??= (async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}api/categories`);
    if (!response.ok) throw new Error("Impossible de charger les catégories.");
    missionCategories.value = await response.json();
  })().finally(() => { pending = undefined; });
}

export function missionCategoryImage(name?: string) {
  return name === "Déménagement et manutention" ? movingImage : cleaningImage;
}
