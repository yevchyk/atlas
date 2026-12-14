import { distanceMeters, type LatLng } from "@atlas/shared";

/**
 * The player on the map: a painted traveller with a red scarf instead of a dot. They walk while the
 * position moves and unfold a map when it stops.
 */

const spriteUrls = import.meta.glob<string>("../../../../assets/map/sprites/traveller-*.png", {
  eager: true,
  query: "?url",
  import: "default",
});
const spriteUrl = (name: string) =>
  Object.entries(spriteUrls).find(([path]) => path.endsWith(`/${name}.png`))?.[1] ?? "";

export interface Traveller {
  element: HTMLElement;
  /** Call with every new position of the player. */
  moveTo(position: LatLng): void;
  remove(): void;
}

export function createTraveller(): Traveller {
  const element = document.createElement("div");
  element.className = "player-traveller";
  element.title = "Ти тут";
  const img = document.createElement("img");
  img.alt = "";
  img.src = spriteUrl("traveller-map");
  element.appendChild(img);

  let last: LatLng | null = null;
  let movedAt = 0;
  let frame = 0;

  // Walk cycle: a few cheap updates a second.
  const timer = window.setInterval(() => {
    const now = Date.now();
    const walking = now - movedAt < 2_500;
    frame = (frame + 1) % 2;
    const want = walking ? (frame === 0 ? "traveller-walk-1" : "traveller-walk-2") : "traveller-map";
    const url = spriteUrl(want);
    if (url && img.getAttribute("src") !== url) img.src = url;
  }, 300);

  return {
    element,
    moveTo(position) {
      if (last && distanceMeters(last, position) > 0.8) {
        movedAt = Date.now();
        const dLng = position.lng - last.lng;
        // Painted facing right: mirror when heading west.
        img.style.transform = dLng < 0 ? "scaleX(-1)" : "";
      }
      last = position;
    },
    remove() {
      window.clearInterval(timer);
      element.remove();
    },
  };
}
