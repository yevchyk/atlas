/** What is left of both armies, percent: ours in blue, theirs in red, both shrink towards the middle. */
export function Strength({ side, left }: { side: "own" | "foe"; left: number }) {
  return (
    <span className={`fb-bar ${side}`}>
      <i style={{ width: `${Math.max(0, Math.min(100, left))}%` }} />
    </span>
  );
}

export function Scale({ own, foe }: { own: number; foe: number }) {
  return (
    <span className="fb-scale">
      <Strength side="own" left={own} />
      <Strength side="foe" left={foe} />
    </span>
  );
}
