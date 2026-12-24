import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { followNotes } from "./battle3d/online/push";
import { sound } from "./sound/player";
import { Crash, reloadOnUpdate } from "./ui/Crash";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

followNotes();
sound.arm();
reloadOnUpdate();

createRoot(root).render(
  <StrictMode>
    <Crash>
      <App />
    </Crash>
  </StrictMode>,
);
