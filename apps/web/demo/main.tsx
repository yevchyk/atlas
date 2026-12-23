import { createRoot } from "react-dom/client";
import { BattleHall } from "../src/battle3d/BattleHall";
import { sound } from "../src/sound/player";

/** The big battles on their own page, without the server and the rest of the game: `pnpm --filter @atlas/web demo`. */
const root = document.getElementById("root");
sound.arm();
if (root) createRoot(root).render(<BattleHall admin />);
