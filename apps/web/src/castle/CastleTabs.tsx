/** The two sides of one castle: the walls around it and the household within. */
export function CastleTabs({ at }: { at: "fort" | "household" }) {
  return (
    <nav className="fb-segment" aria-label="Замок">
      <a href="#/battles/fort" className={at === "fort" ? "on" : ""} aria-current={at === "fort" ? "page" : undefined}>
        Укріплення
      </a>
      <a href="#/castle" className={at === "household" ? "on" : ""} aria-current={at !== "fort" ? "page" : undefined}>
        Господарство
      </a>
    </nav>
  );
}
