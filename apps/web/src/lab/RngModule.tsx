import { createRng } from "@atlas/battle";
import { useState } from "react";

export function RngModule() {
  const [seed, setSeed] = useState(42);
  const rng = createRng(seed);
  const rolls = Array.from({ length: 10 }, () => rng.int(1, 6));

  return (
    <div>
      <label>
        Seed: <input type="number" value={seed} onChange={(event) => setSeed(Number(event.target.value) || 0)} />
      </label>
      <p>Десять кидків d6: {rolls.join(", ")}</p>
      <p className="muted">Повернися до того самого seed — кидки будуть ті самі.</p>
    </div>
  );
}
