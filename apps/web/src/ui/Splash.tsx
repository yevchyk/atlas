import "../battle3d/battle3d.css";
import "./ui.css";

/** The dark screen while something is on its way. */
export function Splash({ text, about }: { text: string; about?: string }) {
  return (
    <main className="fb ui-splash" aria-busy="true">
      <div>
        <p>{text}</p>
        {about && <small>{about}</small>}
      </div>
    </main>
  );
}
