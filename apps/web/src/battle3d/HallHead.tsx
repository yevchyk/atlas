import type { ReactNode } from "react";
import { GameNav } from "../ui/GameNav";
import { Icon } from "./icons";

export const pages = { battles: "Битви", army: "Військо", castle: "Замок", forge: "Кузня" } as const;
export type Page = keyof typeof pages;

/** The head of the hall and the menu under the thumb. The forge is only for those who run the game. */
export function HallHead(p: {
  page: Page;
  admin: boolean;
  /** The Lab has a heading of its own around this screen. */
  heading?: "h1" | "h2";
  /** What the player has, next to the title. */
  wallet?: ReactNode;
  onPage: (page: Page) => void;
  /** The way to the map of the game. */
  onMap?: () => void;
  /** The way out where there is no map: the Lab. */
  onLeave?: () => void;
}) {
  const Title = p.heading ?? (p.onLeave ? "h2" : "h1");
  return (
    <>
      <header>
        {p.onLeave && (
          <button type="button" className="fb-round" onClick={p.onLeave} aria-label="Назад">
            <Icon name="back" />
          </button>
        )}
        <Title className="fb-hall-title">{pages[p.page]}</Title>
        {p.wallet}
      </header>
      <GameNav
        at={p.page}
        admin={p.admin}
        map={p.onMap !== undefined}
        onGo={(place) => (place === "map" ? p.onMap?.() : p.onPage(place))}
      />
    </>
  );
}
