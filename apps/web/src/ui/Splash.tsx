import cover from "../battle3d/art/cards/kharakternyk.webp?url";
import "../battle3d/battle3d.css";
import "./ui.css";

/** The painting while something is on its way. */
export function Splash({ text }: { text: string }) {
  return (
    <main className="fb ui-splash" aria-busy="true">
      <img src={cover} alt="" />
      <p>{text}</p>
      <span className="fb-bar wait">
        <i />
      </span>
    </main>
  );
}
