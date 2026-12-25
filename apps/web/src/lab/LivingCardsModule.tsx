import { useMemo, useState } from "react";
import { BigCard } from "../battle3d/BigCard";
import { Fighter } from "../battle3d/Camp";
import { roster } from "../battle3d/data";
import "../battle3d/battle3d.css";

/** Every painted card of the big battles: open one to see it live, turn them over with a swipe or arrows. */
export function LivingCardsModule() {
  const known = useMemo(() => roster(), []);
  const all = Object.keys(known.troops);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="fb fb-inline">
      <div className="cp">
        <ul className="cp-rows">
          {all.map((id) => (
            <li key={id}>
              <Fighter id={id} known={known} n={known.troops[id]?.count ?? 0} onOpen={setOpen} />
            </li>
          ))}
        </ul>
      </div>
      {open && <BigCard id={open} known={known} among={all} onTurn={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}
