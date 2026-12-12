import {
  PhBaby, PhBicycle, PhBroom, PhConfetti, PhCookingPot, PhFileText, PhGraduationCap,
  PhHammer, PhHandHeart, PhLaptop, PhPalette, PhPawPrint, PhPlant, PhScissors,
  PhStar, PhStorefront, PhTruck,
} from "@phosphor-icons/vue";
import type { Component } from "vue";

export function skillKey(name: string) {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").replace(/’/g, "'").toLocaleLowerCase("fr");
}

const icons = new Map<string, Component>([
  [skillKey("Bricolage"), PhHammer],
  [skillKey("Jardinage"), PhPlant],
  [skillKey("Déménagement & logistique"), PhTruck],
  [skillKey("Ménage & entretien"), PhBroom],
  [skillKey("Garde d'enfants"), PhBaby],
  [skillKey("Garde d'animaux"), PhPawPrint],
  [skillKey("Soutien scolaire"), PhGraduationCap],
  [skillKey("Informatique"), PhLaptop],
  [skillKey("Livraison & transport"), PhBicycle],
  [skillKey("Administratif & rédaction"), PhFileText],
  [skillKey("Aide à la personne"), PhHandHeart],
  [skillKey("Cuisine & restauration"), PhCookingPot],
  [skillKey("Animation & sport"), PhConfetti],
  [skillKey("Vente & commerce"), PhStorefront],
  [skillKey("Création & communication"), PhPalette],
  [skillKey("Couture & retouches"), PhScissors],
]);

export function skillIcon(key: string) {
  return icons.get(key) ?? PhStar;
}
