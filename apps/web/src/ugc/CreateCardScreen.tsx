import { type CreatureDraft, checkDraft, type SubmissionView, submissionStateNames } from "@atlas/shared";
import { type ChangeEvent, useCallback, useEffect, useState } from "react";
import { ApiError } from "../api";
import { CardPreview } from "./CardPreview";
import { type MySubmissions, prepareArt, type UgcClient, type UgcTerms } from "./client";
import { draftContext } from "./content";
import { DraftForm, emptyDraft } from "./DraftForm";

interface Editing {
  id: string | null;
  draft: CreatureDraft;
  art: { id: string; url: string } | null;
}

const errorText = (caught: unknown) => {
  if (!(caught instanceof ApiError)) return "Сервер недоступний.";
  const problems = (caught.details.problems as { message: string }[] | undefined) ?? [];
  return [caught.message, ...problems.map((p) => p.message)].join(" ");
};

/** The card creator: the player's submissions, and a form to make a new card and send it for review. */
export function CreateCardScreen({ client }: { client: UgcClient }) {
  const [mine, setMine] = useState<MySubmissions | null>(null);
  const [terms, setTerms] = useState<UgcTerms | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [list, rules] = await Promise.all([client.mine(), client.rules()]);
      setMine(list);
      setTerms(rules.terms);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (label: string, run: () => Promise<void>) => {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await run();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy("");
    }
  };

  const save = async (current: Editing): Promise<Editing> => {
    const saved = current.id
      ? await client.update(current.id, current.draft, current.art?.id ?? null)
      : await client.create(current.draft, current.art?.id ?? null);
    const next = { ...current, id: saved.id };
    setEditing(next);
    return next;
  };

  const pickArt = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !editing) return;
    void act("art", async () => {
      const art = await client.uploadArt(await prepareArt(file));
      setEditing({ ...editing, art });
    });
  };

  if (editing) {
    const check = checkDraft(editing.draft, draftContext);
    const left = mine ? mine.week.limit - mine.week.used : null;
    return (
      <div className="create-card">
        <p>
          <button type="button" onClick={() => setEditing(null)}>
            ← Мої картки
          </button>
        </p>
        <h2>{editing.id ? "Чернетка" : "Нова картка"}</h2>
        <CardPreview draft={editing.draft} artUrl={editing.art?.url} />
        <label className="art-pick">
          {editing.art ? "Змінити арт" : "Додати арт"} (фото чи малюнок, обріжемо до квадрата)
          <input type="file" accept="image/png,image/jpeg,image/webp,image/*" onChange={pickArt} />
        </label>
        {busy === "art" && <p className="muted">Завантажую картинку…</p>}
        <DraftForm draft={editing.draft} onChange={(draft) => setEditing({ ...editing, draft })} />
        {terms && (
          <fieldset className="terms">
            <legend>Умови</legend>
            <ul>
              {terms.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <label className="check">
              <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />{" "}
              Погоджуюсь
            </label>
          </fieldset>
        )}
        {left !== null && (
          <p className="muted">
            Цього тижня можна подати ще {Math.max(0, left)} з {mine?.week.limit}.
          </p>
        )}
        {error && <p className="error">{error}</p>}
        {notice && <p>{notice}</p>}
        <div className="create-actions">
          <button
            type="button"
            disabled={busy !== ""}
            onClick={() => act("save", async () => void (await save(editing)))}
          >
            {busy === "save" ? "Зберігаю…" : "Зберегти чернетку"}
          </button>
          <button
            type="button"
            disabled={busy !== "" || !check.complete || !editing.art || !agreed || !terms || left === 0}
            onClick={() =>
              act("submit", async () => {
                const saved = await save(editing);
                const sent = await client.submit(saved.id as string, terms?.version ?? "");
                setEditing(null);
                setAgreed(false);
                setNotice(
                  sent.state === "ai_rejected"
                    ? `Фільтр не пропустив картку: ${sent.reason ?? ""}`
                    : "Картку подано! Модератор перегляне її найближчим часом.",
                );
                await load();
              })
            }
          >
            {busy === "submit" ? "Подаю…" : "Подати на модерацію"}
          </button>
        </div>
        {!editing.art && <p className="muted">Щоб подати, додай арт.</p>}
      </div>
    );
  }

  const open = (s: SubmissionView) => setEditing({ id: s.id, draft: s.draft, art: s.art });
  const copy = (s: SubmissionView) => setEditing({ id: null, draft: s.draft, art: s.art });

  return (
    <div className="create-card">
      {mine && (
        <p className="muted">
          Цього тижня подано {mine.week.used} з {mine.week.limit}.
        </p>
      )}
      <p>
        <button
          type="button"
          className="primary"
          onClick={() => setEditing({ id: null, draft: emptyDraft(), art: null })}
        >
          + Нова картка
        </button>
      </p>
      {notice && <p>{notice}</p>}
      {error && <p className="error">{error}</p>}
      {mine && mine.submissions.length === 0 && <p className="muted">Ще жодної картки. Створи першу!</p>}
      <ul className="submission-list">
        {mine?.submissions.map((s) => (
          <li key={s.id}>
            {s.art && <img src={s.art.url} alt="" />}
            <div>
              <strong>{s.draft.name?.trim() || "Без імені"}</strong>
              <br />
              <span className={`state state-${s.state}`}>{submissionStateNames[s.state]}</span>
              {s.reason && <p className="error">{s.reason}</p>}
              <p>
                {s.state === "draft" && (
                  <button type="button" onClick={() => open(s)}>
                    Редагувати
                  </button>
                )}{" "}
                {(s.state === "draft" || s.state === "pending_review") && (
                  <button
                    type="button"
                    onClick={() =>
                      act("withdraw", async () => {
                        await client.withdraw(s.id);
                        await load();
                      })
                    }
                  >
                    {s.state === "draft" ? "Видалити" : "Відкликати"}
                  </button>
                )}
                {(s.state === "rejected" || s.state === "ai_rejected") && (
                  <button type="button" onClick={() => copy(s)}>
                    Виправити й подати знову
                  </button>
                )}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
