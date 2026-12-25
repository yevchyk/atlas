import type { ReactNode } from "react";
import { type Scene, sceneOf } from "../ui/art";
import { GameNav } from "../ui/GameNav";
import { Icon } from "./icons";

export const pages = { battles: "Битви", army: "Військо", castle: "Замок", forge: "Кузня" } as const;
export type Page = keyof typeof pages;
/** Pages whose first line already says where one is: their title is only read aloud. */
const quiet: readonly Page[] = ["battles", "army", "castle"];
const scenes: Record<Page, Scene> = { battles: "table", army: "camp", castle: "castle", forge: "forge" };

/** The head of the hall and the menu under the thumb. The forge is only for those who run the game. */
export function HallHead(p: {
  page: Page;
  admin: boolean;
  /** The Lab has a heading of its own around this screen. */
  heading?: "h1" | "h2";
  /** What the player has, next to the title. */
  wallet?: ReactNode;
  /** Another name and another place behind it. Null: the page under the menu puts up its own. */
  title?: string | null;
  /** A place on the map has one way out: back to the map. */
  noMenu?: boolean;
  onPage: (page: Page) => void;
  /** The way to the map of the game. */
  onMap?: () => void;
  /** The way out where there is no map: the Lab. */
  onLeave?: () => void;
}) {
  const Title = p.heading ?? (p.onLeave ? "h2" : "h1");
  const scene = p.title === null ? null : sceneOf(scenes[p.page]);
  return (
    <>
      {scene && <img className="ui-scene" src={scene} alt="" />}
      <header className="ui-top">
        {p.onLeave && (
          <button type="button" className="fb-round" onClick={p.onLeave} aria-label="Назад">
            <Icon name="back" />
          </button>
        )}
        {p.wallet}
      </header>
      {p.title !== null && (
        <Title className={quiet.includes(p.page) ? "ui-unseen" : "fb-hall-title"}>{p.title ?? pages[p.page]}</Title>
      )}
      {!p.noMenu && (
        <GameNav
          at={p.page}
          admin={p.admin}
          map={p.onMap !== undefined}
          onGo={(place) => (place === "map" ? p.onMap?.() : p.onPage(place))}
        />
      )}
    </>
  );
}
