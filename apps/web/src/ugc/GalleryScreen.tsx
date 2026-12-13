import { useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { CardPreview } from "./CardPreview";
import type { PlayerCreature } from "./playerCreatures";

export const reportReasonNames = {
  "stolen-art": "Чужий арт",
  offensive: "Образливо",
  adult: "18+",
  politics: "Політика",
  other: "Інше",
} as const;
export type ReportReason = keyof typeof reportReasonNames;

export interface GalleryClient {
  creatures(): Promise<PlayerCreature[]>;
  report(id: string, reason: ReportReason, text: string): Promise<void>;
}

export const serverGalleryClient: GalleryClient = {
  creatures: async () => (await api<{ creatures: PlayerCreature[] }>("/creatures/player")).creatures,
  report: async (id, reason, text) => {
    await api(`/ugc/cards/${id}/report`, { method: "POST", body: { reason, text: text || undefined } });
  },
};

function ReportBox({ id, client }: { id: string; client: GalleryClient }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState("");

  if (result) return <p className="muted">{result}</p>;
  if (!open)
    return (
      <button type="button" className="link-button" onClick={() => setOpen(true)}>
        Поскаржитись
      </button>
    );
  return (
    <div className="report-box">
      <div className="quick-reasons">
        {(Object.keys(reportReasonNames) as ReportReason[]).map((r) => (
          <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>
            {reportReasonNames[r]}
          </button>
        ))}
      </div>
      <label>
        Пояснення (необов'язково)
        <textarea rows={2} maxLength={500} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <p>
        <button type="button" onClick={() => setOpen(false)}>
          Скасувати
        </button>{" "}
        <button
          type="button"
          disabled={!reason}
          onClick={async () => {
            try {
              await client.report(id, reason as ReportReason, text.trim());
              setResult("Дякуємо, модератор перегляне картку.");
            } catch (caught) {
              setResult(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
            }
          }}
        >
          Надіслати скаргу
        </button>
      </p>
    </div>
  );
}

/** All active player cards, newest first, with their authors. */
export function GalleryScreen({ client }: { client: GalleryClient }) {
  const [cards, setCards] = useState<PlayerCreature[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    client
      .creatures()
      .then((list) => setCards(list.filter((c) => c.status === "active").reverse()))
      .catch(() => setError("Сервер недоступний."));
  }, [client]);

  return (
    <div className="gallery">
      {error && <p className="error">{error}</p>}
      {cards?.length === 0 && <p className="muted">Ще жодної схваленої картки. Твоя може бути першою!</p>}
      {cards?.map((card) => (
        <div key={card.id} className="gallery-item">
          <CardPreview draft={card} artUrl={card.art.url} author={card.author} winner={card.winner} />
          <ReportBox id={card.id} client={client} />
        </div>
      ))}
    </div>
  );
}
