import { shallowRef } from "vue";
import fallbackImage from "./assets/mission-categories-default-images/Autres services.png";

const categoryImageFiles = import.meta.glob<string>("./assets/mission-categories-default-images/*.png", {
  eager: true,
  import: "default",
  query: "?url",
});

function categoryImageKey(name: string) {
  return name.trim().normalize("NFC").replaceAll("’", "'").toLocaleLowerCase("fr");
}

const categoryImages = new Map(Object.entries(categoryImageFiles).map(([path, url]) => {
  const filename = path.slice(path.lastIndexOf("/") + 1, -".png".length);
  return [categoryImageKey(filename), url] as const;
}));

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
  return categoryImages.get(categoryImageKey(name ?? "")) ?? fallbackImage;
}
