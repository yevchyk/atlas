import type { FieldOrder, Squad } from "@atlas/battle/field";
import { many } from "../ui/words";
import { Cost } from "./Strike";

/** The horn: one word for all who stand and wait for it. */
export function Horn(p: {
  squads: readonly Squad[];
  cost: number;
  /** The captain has just asked about it. */
  guide: boolean;
  onOrder: (order: FieldOrder) => boolean;
}) {
  const stay = p.squads.filter(
    (s) => s.status === "line" && s.stance === "defend" && s.order.kind === "none" && !s.fighting,
  );
  if (stay.length < 2) return null;
  const idle = stay.filter((s) => !s.shooting && !s.moving).length;
  return (
    <div className="fb-acts">
      <button
        type="button"
        className={`fb-strike ${p.guide ? "guide" : ""}`}
        onClick={() => p.onOrder({ type: "stance", squads: stay.map((s) => s.id), stance: "attack" })}
      >
        <span>
          <b>Усі вперед!</b>
          <small>{idle > 1 ? `${many(idle, ["загін", "загони", "загонів"])} чекають слова` : "годі стояти"}</small>
        </span>
        <Cost of={p.cost} />
      </button>
    </div>
  );
}
