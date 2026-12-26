import "./battle3d.css";
import "./march.css";

/** Said only when it is a warning: whoever is stronger sees it on the beam. */
function warning(share: number, safe: boolean): string | null {
  if (share >= 46) return null;
  if (share >= 37) return "Вони сильніші";
  return safe ? "Надто сильні: приходь із більшим військом" : "Надто сильні: можна втратити всіх";
}

/** One trough for both: ours grows from the left, theirs from the right. `told`: with the numbers in it. */
export function Beam({ share, told = false }: { share: number; told?: boolean }) {
  const own = Math.round(Math.max(0, Math.min(100, share)));
  const say = (n: number) => told && n >= 14 && `${n}%`;
  return (
    <span className={`wg-beam ${told ? "told" : ""}`} role="img" aria-label={`${own}% проти ${100 - own}%`}>
      <i style={{ flexGrow: own }}>{say(own)}</i>
      <i style={{ flexGrow: 100 - own }}>{say(100 - own)}</i>
    </span>
  );
}

/**
 * Two armies on one beam: ours in blue, theirs in red, each with its strength and its share of both. The word
 * "strength" stands beside the numbers: they are not heads. `safe`: whatever happens, nobody falls for good.
 */
export function Weigh(p: { own: number; foe: number; foeName: string; safe?: boolean }) {
  const [own, foe] = [Math.round(p.own), Math.round(p.foe)];
  const share = own + foe === 0 ? 50 : Math.round((100 * own) / (own + foe));
  const say = own > 0 ? warning(share, p.safe ?? false) : null;
  return (
    <div className="wg">
      <p>
        <span>
          Твоя сила <b>{own}</b>
        </span>
        <span>
          {p.foeName} <b>{foe}</b>
        </span>
      </p>
      <Beam share={share} told />
      {say && <small>{say}</small>}
    </div>
  );
}
