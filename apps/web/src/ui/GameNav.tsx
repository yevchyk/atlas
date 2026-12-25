import { Icon } from "../battle3d/icons";
import "../battle3d/battle3d.css";
import { signOf } from "./art";
import "./ui.css";

const places = {
  map: "Мапа",
  battles: "Битви",
  army: "Військо",
  castle: "Замок",
  forge: "Кузня",
} as const;
export type Place = keyof typeof places;

/** The menu at the bottom of the screen, where a thumb reaches it: the same on every page of the game. */
export function GameNav(p: {
  at: Place;
  admin: boolean;
  /** The Lab and the demo have no map to go to. */
  map?: boolean;
  /** Numbers on the icons: battles that go on. */
  badges?: Partial<Record<Place, number>>;
  onGo: (place: Place) => void;
}) {
  return (
    <nav className="ui-nav" aria-label="Гра">
      {(Object.keys(places) as Place[])
        .filter((place) => (place !== "forge" || p.admin) && (place !== "map" || (p.map ?? true)))
        .map((place) => (
          <button
            key={place}
            type="button"
            data-place={place}
            aria-current={place === p.at ? "page" : undefined}
            onClick={() => p.onGo(place)}
          >
            {signOf(`nav-${place}`) ? (
              <img src={signOf(`nav-${place}`) ?? ""} alt="" draggable={false} />
            ) : (
              <Icon name={place} size={26} />
            )}
            <span>{places[place]}</span>
            {(p.badges?.[place] ?? 0) > 0 && <i>{p.badges?.[place]}</i>}
          </button>
        ))}
    </nav>
  );
}

/** Where each place of the menu lives. */
export const hrefOf: Record<Place, string> = {
  map: "#/",
  battles: "#/battles",
  army: "#/battles/army",
  castle: "#/castle",
  forge: "#/battles/forge",
};
