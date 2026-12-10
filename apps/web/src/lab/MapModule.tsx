import { HomeMap } from "../map/HomeMap";

export function MapModule() {
  return (
    <div>
      <p className="muted">
        Стиль карти — <code>assets/map/style.json</code> (тимчасовий «пергамент», поки Codex не зробить фентезійний).
        Центр — позиція із симулятора локації.
      </p>
      <HomeMap />
    </div>
  );
}
