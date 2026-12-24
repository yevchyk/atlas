import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { troubleText } from "./trouble";
import "../battle3d/battle3d.css";
import "./report.css";

const deviceNow = (): string =>
  `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio} ${navigator.userAgent}`.slice(0, 400);

/**
 * Tells the makers of the game about a problem, from any screen. Goes with it: the screen and the kind of phone, and
 * never where the player is.
 */
export function Report({ error, onClose }: { error?: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"write" | "send" | "sent">("write");
  const [said, setSaid] = useState<string | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    setState("send");
    setSaid(null);
    try {
      const whole = error ? `${text}\n\n${error}` : text;
      // The path of a battle or a lair says which one, not where it is.
      const body = { text: whole.slice(0, 2000), screen: window.location.hash.slice(0, 200), device: deviceNow() };
      await api("/reports", { method: "POST", body });
      setState("sent");
    } catch (caught) {
      setSaid(troubleText(caught));
      setState("write");
    }
  };
  return (
    <dialog className="fb-panel rp" ref={box} onClose={onClose} aria-labelledby="rp-title">
      {state === "sent" ? (
        <>
          <h2 id="rp-title">Дякуємо</h2>
          <p>Повідомлення дійшло. Ми його прочитаємо.</p>
          <button type="button" className="fb-main" onClick={() => box.current?.close()}>
            До гри
          </button>
        </>
      ) : (
        <form onSubmit={send}>
          <h2 id="rp-title">Повідомити про проблему</h2>
          <label>
            Що сталося і що ти робив перед тим?
            <textarea
              value={text}
              rows={5}
              minLength={3}
              maxLength={1500}
              required
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <small>Разом із текстом підуть назва екрана й модель браузера. Твоє місцезнаходження не надсилається.</small>
          {said && <p role="alert">{said}</p>}
          <footer>
            <button type="submit" className="fb-main" disabled={state === "send"}>
              Надіслати
            </button>
            <button type="button" className="fb-quiet" onClick={() => box.current?.close()}>
              Скасувати
            </button>
          </footer>
        </form>
      )}
    </dialog>
  );
}
