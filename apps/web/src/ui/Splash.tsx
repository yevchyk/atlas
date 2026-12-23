import "../battle3d/battle3d.css";
import "./ui.css";

/** The dark screen while something is on its way. */
export function Splash({ text }: { text: string }) {
  return (
    <main className="fb ui-splash" aria-busy="true">
      <p>{text}</p>
    </main>
  );
}
