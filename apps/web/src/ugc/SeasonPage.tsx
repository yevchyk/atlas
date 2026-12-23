import { SeasonScreen, serverSeasonClient } from "./SeasonScreen";

export function SeasonPage() {
  return (
    <main className="page">
      <p>
        <a href="#/">← До гри</a>
      </p>
      <h1>Конкурс карток</h1>
      <SeasonScreen client={serverSeasonClient} />
    </main>
  );
}
