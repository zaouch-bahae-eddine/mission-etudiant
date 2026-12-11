import type { LocationQuery } from "vue-router";

export const missionSortOptions = [
  { value: "recent", label: "Plus récentes" },
  { value: "oldest", label: "Plus anciennes" },
  { value: "price-asc", label: "Prix croissants" },
  { value: "price-desc", label: "Prix décroissants" },
] as const;

export type MissionFeedFilters = {
  q: string;
  city: string;
  postalCode: string;
  sort: typeof missionSortOptions[number]["value"];
  categories: number[];
};

export function readMissionFeedFilters(query: LocationQuery): MissionFeedFilters {
  const sort = missionSortOptions.find(({ value }) => value === query.sort)?.value ?? "recent";
  const categories = typeof query.categories === "string" ? query.categories.split(",") : [];
  return {
    q: typeof query.q === "string" ? query.q.trim().slice(0, 120) : "",
    city: typeof query.city === "string" ? query.city.trim().slice(0, 100) : "",
    postalCode: typeof query.postalCode === "string" && /^\d{5}$/.test(query.postalCode) ? query.postalCode : "",
    sort,
    categories: [...new Set(categories.filter((id) => /^[1-9]\d{0,9}$/.test(id)).map(Number))]
      .filter((id) => id <= 2_147_483_647).slice(0, 50),
  };
}

export function missionFeedFilterQuery(filters: MissionFeedFilters) {
  const categories = filters.categories.slice(0, 50);
  return {
    q: filters.q.trim() || undefined,
    city: filters.city.trim() || undefined,
    postalCode: /^\d{5}$/.test(filters.postalCode) ? filters.postalCode : undefined,
    sort: filters.sort === "recent" ? undefined : filters.sort,
    categories: categories.length ? categories.join(",") : undefined,
  };
}
