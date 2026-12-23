import { Icon } from "./icons";

export const pages = { battles: "Битви", army: "Військо", castle: "Замок", forge: "Кузня" } as const;
export type Page = keyof typeof pages;

/** The head of the hall. The forge is only for those who run the game: players never assemble fighters. */
export function HallHead(p: {
  page: Page;
  admin: boolean;
  /** The Lab has a heading of its own around this screen. */
  heading?: "h1" | "h2";
  onPage: (page: Page) => void;
  onLeave?: () => void;
}) {
  const Title = p.heading ?? (p.onLeave ? "h2" : "h1");
  return (
    <header>
      {p.onLeave && (
        <button type="button" className="fb-round" onClick={p.onLeave} aria-label="Назад">
          <Icon name="back" />
        </button>
      )}
      <Title className="fb-hall-title">{p.onLeave ? pages[p.page] : "Атлас"}</Title>
      <nav className="fb-tabs">
        {(Object.keys(pages) as Page[])
          .filter((page) => page !== "forge" || p.admin)
          .map((page) => (
            <button key={page} type="button" className={page === p.page ? "on" : ""} onClick={() => p.onPage(page)}>
              {pages[page]}
            </button>
          ))}
      </nav>
    </header>
  );
}
