import "./ui.css";

/** A face in a round iron frame: blue enamel for one's own, a red one for the enemy, a plain one for the rest. */
export function Ring({ url, side = "place" }: { url: string | null | undefined; side?: "own" | "foe" | "place" }) {
  return <span className={`ui-ring ${side}`}>{url && <img src={url} alt="" draggable={false} loading="lazy" />}</span>;
}
