import { HomeMap } from "../map/HomeMap";
import { InFrame } from "./InFrame";

const guest = { id: "lab", name: "Мандрівник", email: "lab@example.com", role: "player" } as const;

export function MapModule() {
  return (
    <div>
      <p className="muted">
        Головний екран гри. Стиль мапи в <code>assets/map/style.json</code>, центр беремо із симулятора локації. Усе
        довкола і гаманець з'являються, коли ти увійшов.
      </p>
      <InFrame>
        <HomeMap player={guest} onLeave={() => undefined} onPlayer={() => undefined} />
      </InFrame>
    </div>
  );
}
