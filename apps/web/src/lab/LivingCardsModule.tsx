import { useMemo, useState } from "react";
import { Fighter } from "../battle3d/Barracks";
import { BigCard } from "../battle3d/BigCard";
import { roster } from "../battle3d/data";
import "../battle3d/battle3d.css";

/** Every painted card of the big battles: open one to see it live, turn them over with a swipe or arrows. */
export function LivingCardsModule() {
  const known = useMemo(() => roster(), []);
  const all = Object.keys(known.troops);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="fb fb-inline">
      <div className="fb-cards">
        {all.map((id) => (
          <Fighter key={id} id={id} known={known} foot={`${known.troops[id]?.count ?? 0}`} onOpen={setOpen} />
        ))}
      </div>
      {open && <BigCard id={open} known={known} among={all} onTurn={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}
