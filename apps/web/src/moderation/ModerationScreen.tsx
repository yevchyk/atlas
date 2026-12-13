import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../api";
import { CardPreview } from "../ugc/CardPreview";
import { reportReasonNames } from "../ugc/GalleryScreen";
import type { FeedbackItem, ModerationClient, QueueItem, ReportedCard } from "./client";

const quickReasons = [
  "Арт чужий або знайдений в інтернеті.",
  "Образливий чи неприйнятний зміст.",
  "Картка не підходить до сетингу гри.",
  "Низька якість арту.",
];

const kindNames: Record<FeedbackItem["kind"], string> = { bug: "Проблема", idea: "Ідея", other: "Інше" };

const errorText = (caught: unknown) => (caught instanceof ApiError ? caught.message : "Сервер недоступний.");

function QueueCard({
  item,
  client,
  onDone,
}: {
  item: QueueItem;
  client: ModerationClient;
  onDone: (text: string) => void;
}) {
  const [name, setName] = useState(item.draft.name ?? "");
  const [lore, setLore] = useState(item.draft.lore ?? "");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
      onDone(done);
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  };

  const edits = {
    ...(name !== item.draft.name ? { name } : {}),
    ...(lore !== item.draft.lore ? { lore } : {}),
  };

  return (
    <article className="queue-card">
      <CardPreview draft={{ ...item.draft, name, lore }} artUrl={item.art?.url} author={item.authorName} />
      <p className="muted">
        Подано {new Date(item.submittedAt).toLocaleString("uk-UA")} · бюджет {item.cost}
        {item.budget !== null && ` з ${item.budget}`} · у автора схвалено {item.authorHistory.approved}, відхилено{" "}
        {item.authorHistory.rejected}
      </p>
      {item.filterFlags.length > 0 && (
        <ul className="flags">
          {item.filterFlags.map((flag) => (
            <li key={flag}>⚠ {flag}</li>
          ))}
        </ul>
      )}
      <details>
        <summary>Підправити ім'я чи легенду</summary>
        <label>
          Ім'я
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Легенда
          <textarea rows={3} value={lore} onChange={(event) => setLore(event.target.value)} />
        </label>
      </details>
      {error && <p className="error">{error}</p>}
      {rejecting ? (
        <div className="reject-box">
          <div className="quick-reasons">
            {quickReasons.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>
                {r}
              </button>
            ))}
          </div>
          <label>
            Причина (автор її побачить)
            <textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <div className="moderation-actions">
            <button type="button" onClick={() => setRejecting(false)}>
              Скасувати
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy || reason.trim().length < 3}
              onClick={() => run(() => client.reject(item.id, reason.trim()), `Відхилено: ${name}`)}
            >
              Відхилити
            </button>
          </div>
        </div>
      ) : (
        <div className="moderation-actions">
          <button type="button" className="danger" disabled={busy} onClick={() => setRejecting(true)}>
            Відхилити…
          </button>
          <button
            type="button"
            className="approve"
            disabled={busy}
            onClick={() => run(() => client.approve(item.id, edits), `Схвалено: ${name}`)}
          >
            Схвалити
          </button>
        </div>
      )}
    </article>
  );
}

/** Moderators' screen: the card queue (one card at a time, phone first) and testers' feedback. */
export function ModerationScreen({ client }: { client: ModerationClient }) {
  const [tab, setTab] = useState<"queue" | "reports" | "feedback">("queue");
  const [reports, setReports] = useState<ReportedCard[] | null>(null);
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [feedback, setFeedback] = useState<FeedbackItem[] | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [q, f, r] = await Promise.all([client.queue(), client.feedback(), client.reports()]);
      setQueue(q);
      setFeedback(f);
      setReports(r);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = queue?.[0];

  return (
    <div className="moderation">
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "queue"} onClick={() => setTab("queue")}>
          Картки{queue ? ` (${queue.length})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "reports"} onClick={() => setTab("reports")}>
          Скарги{reports ? ` (${reports.length})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "feedback"} onClick={() => setTab("feedback")}>
          Відгуки{feedback ? ` (${feedback.length})` : ""}
        </button>
        <button type="button" onClick={() => void load()} aria-label="Оновити">
          ↻
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice-ok">{notice}</p>}
      {tab === "queue" && (
        <>
          {queue && queue.length === 0 && <p className="muted">Черга порожня. 🎉</p>}
          {current && (
            <QueueCard
              key={current.id}
              item={current}
              client={client}
              onDone={(text) => {
                setNotice(text);
                setQueue((q) => q?.slice(1) ?? null);
              }}
            />
          )}
        </>
      )}
      {tab === "reports" && (
        <>
          {reports?.length === 0 && <p className="muted">Скарг немає.</p>}
          {reports?.map((card) => (
            <article key={card.creature.id} className="queue-card">
              <CardPreview draft={card.creature} artUrl={card.creature.art.url} author={card.creature.author} />
              {card.status === "hidden" && <p className="flags">Приховано з лігв до твого рішення.</p>}
              <ul className="feedback-list">
                {card.reports.map((r) => (
                  <li key={`${r.reporterName}-${r.createdAt}`}>
                    <strong>{reportReasonNames[r.reason as keyof typeof reportReasonNames] ?? r.reason}</strong> ·{" "}
                    {r.reporterName}
                    {r.text && <p>{r.text}</p>}
                  </li>
                ))}
              </ul>
              <div className="moderation-actions">
                <button
                  type="button"
                  className="danger"
                  onClick={async () => {
                    await client.decide(card.creature.id, "remove");
                    setNotice(`Знято з гри: ${card.creature.name}`);
                    setReports((list) => list?.filter((c) => c !== card) ?? null);
                  }}
                >
                  Зняти з гри
                </button>
                <button
                  type="button"
                  className="approve"
                  onClick={async () => {
                    await client.decide(card.creature.id, "keep");
                    setNotice(`Залишено: ${card.creature.name}`);
                    setReports((list) => list?.filter((c) => c !== card) ?? null);
                  }}
                >
                  Залишити
                </button>
              </div>
            </article>
          ))}
        </>
      )}
      {tab === "feedback" && (
        <ul className="feedback-list">
          {feedback?.length === 0 && <li className="muted">Відгуків ще немає.</li>}
          {feedback?.map((f) => (
            <li key={f.id}>
              <strong>{kindNames[f.kind]}</strong> · {f.playerName} · {new Date(f.createdAt).toLocaleString("uk-UA")}
              <p>{f.text}</p>
              <p className="muted">
                {f.page} · {f.screen} · {f.userAgent}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
