import { type FormEvent, useState } from "react";
import { ApiError, api } from "../api";

export type FeedbackKind = "bug" | "idea" | "other";

export interface FeedbackPayload {
  kind: FeedbackKind;
  text: string;
  page: string;
  screen: string;
}

const kinds: { id: FeedbackKind; label: string }[] = [
  { id: "bug", label: "Щось не працює" },
  { id: "idea", label: "Ідея" },
  { id: "other", label: "Інше" },
];

export const sendFeedback = (payload: FeedbackPayload) => api("/feedback", { method: "POST", body: payload });

interface Props {
  send?: (payload: FeedbackPayload) => Promise<unknown>;
  onClose?: () => void;
}

/** A short form for testers: what happened, plus the page and screen size, which we add ourselves. */
export function FeedbackForm({ send = sendFeedback, onClose }: Props) {
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [text, setText] = useState("");
  const [state, setState] = useState<"edit" | "sending" | "sent">("edit");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setState("sending");
    try {
      await send({
        kind,
        text,
        page: window.location.hash.replace(/^#/, "") || "/",
        screen: `${window.innerWidth}x${window.innerHeight}`,
      });
      setState("sent");
      setText("");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
      setState("edit");
    }
  };

  if (state === "sent") {
    return (
      <div className="feedback-form">
        <p>Дякуємо! Повідомлення дійшло.</p>
        <p>
          <button type="button" onClick={() => setState("edit")}>
            Написати ще
          </button>{" "}
          {onClose && (
            <button type="button" onClick={onClose}>
              Закрити
            </button>
          )}
        </p>
      </div>
    );
  }

  return (
    <form className="feedback-form" onSubmit={submit}>
      <h2>Повідомити про проблему</h2>
      <div className="feedback-kinds">
        {kinds.map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
            {k.label}
          </button>
        ))}
      </div>
      <label>
        Що сталося?
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={5}
          maxLength={2000}
          minLength={3}
          required
          placeholder="Що робив, що очікував і що побачив"
        />
      </label>
      <p className="muted">Ми додамо сторінку, розмір екрана й браузер, щоб легше знайти проблему.</p>
      {error && <p className="error">{error}</p>}
      <p>
        <button type="submit" disabled={state === "sending"}>
          {state === "sending" ? "Надсилаю…" : "Надіслати"}
        </button>{" "}
        {onClose && (
          <button type="button" onClick={onClose}>
            Скасувати
          </button>
        )}
      </p>
    </form>
  );
}

/** Floating button on every game screen for signed-in players. */
export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="feedback-fab" onClick={() => setOpen(true)} aria-label="Повідомити про проблему">
        ?
      </button>
      {open && (
        <div className="feedback-sheet" role="dialog" aria-modal="true">
          <FeedbackForm onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
