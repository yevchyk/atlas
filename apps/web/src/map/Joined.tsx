import troopsJson from "../../../../content/battle/troops.json";
import { portraitOf } from "../battle3d/portraits";
import { Moment } from "../ui/Moment";

const tales = new Map((troopsJson as ReadonlyArray<{ id: string; tale?: string }>).map((t) => [t.id, t.tale] as const));
const key = "atlas.joined";

/** Whether fighters of this kind join for the first time on this device; from then on they are old friends. */
export function firstJoin(troop: string): boolean {
  try {
    const known = JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
    if (known.includes(troop)) return false;
    localStorage.setItem(key, JSON.stringify([...known, troop]));
    return true;
  } catch {
    return false;
  }
}

/** Somebody new walks with the player from now on: worth more than a grey line. */
export function Joined(p: { name: string; troop: string; count: number; onClose: () => void }) {
  const url = portraitOf(p.troop);
  return (
    <Moment
      over="Тепер ідуть з тобою"
      title={`${p.name}: ${p.count}`}
      art={url && <img className="mm-face" src={url} alt="" />}
      onClose={p.onClose}
    >
      <p>{tales.get(p.troop)}</p>
    </Moment>
  );
}
