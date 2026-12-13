import { CreateCardScreen } from "./CreateCardScreen";
import { serverUgcClient } from "./client";

export function CreateCardPage() {
  return (
    <main className="page">
      <p>
        <a href="#/">← До гри</a>
      </p>
      <h1>Мої картки</h1>
      <p className="muted">
        Створи власну істоту: арт, ім'я, легенда, характеристики. Після модерації вона з'явиться в грі.
      </p>
      <CreateCardScreen client={serverUgcClient} />
    </main>
  );
}
