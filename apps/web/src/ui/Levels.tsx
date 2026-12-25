import "../battle3d/battle3d.css";
import "./ui.css";

/** Diamonds of a level: full ones are built. */
export function Levels({ level, most }: { level: number; most: number }) {
  return (
    <span className="fb-levels" role="img" aria-label={`Рівень ${level} з ${most}`}>
      {Array.from({ length: most }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: dots of a level never change places
        <i key={i} className={i < level ? "full" : ""} />
      ))}
    </span>
  );
}
