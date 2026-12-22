import { createRoot } from "react-dom/client";
import { BattleHall } from "../src/battle3d/BattleHall";

/** The big battles on their own page, without the server and the rest of the game: `pnpm --filter @atlas/web demo`. */
const root = document.getElementById("root");
if (root) createRoot(root).render(<BattleHall admin />);
