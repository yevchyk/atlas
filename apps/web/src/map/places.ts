import objectsJson from "../../../../content/world/objects.json";

/** Places on the map: names, what they give, and how they look until a painting of them lies in ui/art/places. */

const kinds = new Map(objectsJson.objects.map((o) => [o.id, o]));
export const placeName = (kind: string): string => (kind === "outpost" ? "Аванпост" : (kinds.get(kind)?.name ?? kind));

const painted = import.meta.glob("../ui/art/places/*.{webp,png}", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;
export const placePicture = (kind: string): string | null =>
  Object.entries(painted).find(([path]) => path.replace(/^.*\/|\.\w+$/g, "") === kind)?.[1] ?? null;

/** The background of a place without a painting. */
const colors: Record<string, string> = {
  outpost: "#2f6f8a",
  sawmill: "#3f6b3a",
  "ore-mine": "#5d5a5e",
  fair: "#a3752a",
  "water-mill": "#35688f",
  windmill: "#71803a",
  "alchemy-lab": "#6b4a88",
  "sulfur-spring": "#8f7f24",
  "crystal-cave": "#3b8296",
  "gem-shoal": "#9a4233",
  chest: "#8a5a2b",
};
export const placeColor = (kind: string): string => colors[kind] ?? "#44565c";

/** Line drawings, 24×24. */
const signs: Record<string, string> = {
  outpost: "M6 21V9l6-5 6 5v12M4 21h16M10 21v-5h4v5M12 4V1.5l4 1.2-4 1.3",
  sawmill: "M4 13a8 8 0 0 1 16 0zM3 13h18M7 13v4M17 13v4M8 8l1 2M12 6v2.5M16 8l-1 2",
  "ore-mine": "M4 20l9-9M8 5c5 0 9 3 11 8M8 5c2 1 4 2 5.5 3.5M19 13c-1-2-2-4-3.5-5.5",
  fair: "M4 10l8-6 8 6zM5 10v10h14V10M12 4v6M9 20v-5h6v5",
  "water-mill":
    "M12 5a6 6 0 1 0 .1 0zM12 5v12M6 11h12M7.8 6.8l8.4 8.4M16.2 6.8l-8.4 8.4M3 21c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0",
  windmill: "M10 21l1-10h2l1 10zM12 9L5 5M12 9l7-4M12 9l-6 5M12 9l6 5",
  "alchemy-lab": "M10 3h4M11 3v6l-5 9c-.6 1.5.3 3 2 3h8c1.7 0 2.6-1.5 2-3l-5-9V3M8 16h8",
  "sulfur-spring": "M5 20c4 1.5 10 1.5 14 0M8 16c-2-3 2-4 0-7M12 16c-2-4 2-6 0-10M16 16c-2-3 2-4 0-7",
  "crystal-cave": "M8 20L5 12l3-5 3 5-1 8M13 20l-1-10 3-6 3 6-2 10M4 20h16",
  "gem-shoal": "M4 9l4-4h8l4 4-8 10zM4 9h16M9 9l3 10 3-10",
  chest: "M4 11c0-4 2-6 5-6h6c3 0 5 2 5 6zM4 11v8h16v-8M10.5 11v3h3v-3",
};
export const placeSign = (kind: string): string => signs[kind] ?? "M12 4a8 8 0 1 0 .1 0z";
