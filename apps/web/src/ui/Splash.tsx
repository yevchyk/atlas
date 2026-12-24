import { sceneOf } from "./art";
import "../battle3d/battle3d.css";
import "./ui.css";

/** The painting while something is on its way, or with a word about what holds it up. */
export function Splash({ text, about }: { text: string; about?: string }) {
  return (
    <main className="fb ui-splash" aria-busy="true">
      <img src={sceneOf("welcome") ?? ""} alt="" />
      <p>{text}</p>
      {about && <small>{about}</small>}
      <span className="fb-bar wait">
        <i />
      </span>
    </main>
  );
}
