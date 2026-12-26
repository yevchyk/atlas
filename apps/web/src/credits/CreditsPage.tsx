import { type AssetEntry, assetManifestSchema, groupCredits } from "@atlas/shared";
import manifestJson from "../../../../assets/manifest.json";
import { Icon } from "../battle3d/icons";
import "../battle3d/battle3d.css";
import "../ui/ui.css";

const manifest = assetManifestSchema.parse(manifestJson);

/** What came from outside; the game's own pictures have their own words. */
const outside: Partial<Record<AssetEntry["source"], { name: string; url?: string }>> = {
  wesnoth: { name: "Battle for Wesnoth", url: "https://www.wesnoth.org" },
  "game-icons": { name: "game-icons.net", url: "https://game-icons.net" },
  kenney: { name: "Kenney", url: "https://kenney.nl" },
  community: { name: "Автори спільноти" },
};

const Away = ({ to, children }: { to: string; children: string }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
);

export function CreditsPage() {
  const groups = [...groupCredits(manifest.assets)].filter(([source]) => outside[source]);
  return (
    <main className="fb fb-hall">
      <header className="ui-top">
        <a className="fb-round" href="#/" aria-label="Назад">
          <Icon name="back" />
        </a>
      </header>
      <h1 className="fb-hall-title">Автори</h1>
      <div className="fb-hall-body cr">
        <section className="ui-panel">
          <h2>Гра</h2>
          <p>
            Картини, 3D-бійців, будівлі, звук і правила зроблено для Атласу. Малюють мапу й бій MapLibre та three.js.
          </p>
        </section>
        <section className="ui-panel">
          <h2>Мапа й поля битв</h2>
          <p>
            Вулиці, будинки, річки й парки: дані ©{" "}
            <Away to="https://www.openstreetmap.org/copyright">OpenStreetMap</Away> та{" "}
            <Away to="https://overturemaps.org">Overture Maps Foundation</Away>, ліцензія ODbL. Тайли мапи дає{" "}
            <Away to="https://openfreemap.org">OpenFreeMap</Away> за схемою{" "}
            <Away to="https://openmaptiles.org">OpenMapTiles</Away>.
          </p>
        </section>
        <section className="ui-panel">
          <h2>Оповіді про місця</h2>
          <p>
            Що це за замок і коли його збудовано, розказують автори{" "}
            <Away to="https://uk.wikipedia.org">української Вікіпедії</Away>, ліцензія{" "}
            <Away to="https://creativecommons.org/licenses/by-sa/4.0/deed.uk">CC BY-SA 4.0</Away>.
          </p>
        </section>
        <section className="ui-panel">
          <h2>Шрифти</h2>
          <p>
            Alegreya та Alegreya Sans, <Away to="https://www.huertatipografica.com">Huerta Tipográfica</Away>, ліцензія
            SIL Open Font License.
          </p>
        </section>
        {groups.map(([source, lines]) => {
          const from = outside[source];
          if (!from) return null;
          return (
            <section key={source} className="ui-panel">
              <h2>{from.url ? <Away to={from.url}>{from.name}</Away> : from.name}</h2>
              <ul>
                {lines.map((line) => (
                  <li key={`${line.author}-${line.license}`}>
                    {line.author}, {line.license}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </main>
  );
}
