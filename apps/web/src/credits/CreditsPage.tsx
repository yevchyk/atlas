import { type AssetEntry, assetManifestSchema, groupCredits } from "@atlas/shared";
import manifestJson from "../../../../assets/manifest.json";
import { Icon } from "../battle3d/icons";
import "../battle3d/battle3d.css";
import "../ui/ui.css";

const manifest = assetManifestSchema.parse(manifestJson);

const sourceNames: Record<AssetEntry["source"], string> = {
  atlas: "Atlas",
  wesnoth: "Battle for Wesnoth",
  "game-icons": "game-icons.net",
  kenney: "Kenney",
  community: "Автори спільноти",
};

const sourceLinks: Partial<Record<AssetEntry["source"], string>> = {
  wesnoth: "https://www.wesnoth.org",
  "game-icons": "https://game-icons.net",
  kenney: "https://kenney.nl",
};

export function CreditsPage() {
  const groups = groupCredits(manifest.assets);
  const placeholders = manifest.assets.filter((asset) => asset.placeholder).length;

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
          <h2>Карта</h2>
          <p>
            Дані карти ©{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap contributors
            </a>
            . Тайли — OpenFreeMap.
          </p>
        </section>
        {[...groups].map(([source, lines]) => (
          <section key={source} className="ui-panel">
            <h2>
              {sourceLinks[source] ? (
                <a href={sourceLinks[source]} target="_blank" rel="noreferrer">
                  {sourceNames[source]}
                </a>
              ) : (
                sourceNames[source]
              )}
            </h2>
            <ul>
              {lines.map((line) => (
                <li key={`${line.author}-${line.license}`}>
                  {line.author} — {line.license} ({line.count})
                </li>
              ))}
            </ul>
          </section>
        ))}
        {placeholders > 0 && <p className="fb-hint">Тимчасових заглушок: {placeholders}. Їх замінять до релізу.</p>}
      </div>
    </main>
  );
}
