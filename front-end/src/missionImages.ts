export type MissionImage = {
  id: string;
  position: number;
  url: string;
};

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
