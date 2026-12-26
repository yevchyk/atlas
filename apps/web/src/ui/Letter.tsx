import { useEffect, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { type Postcard, paint, size } from "./postcard";
import { Sheet } from "./Sheet";

/**
 * What a card tells of places is said with the first one of its kind; later it only takes the eye from the picture.
 */
function firstCard(known: boolean): boolean {
  const key = known ? "atlas.letter.told.known" : "atlas.letter.told";
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, "1");
  } catch {
    // A private window is told every time.
  }
  return true;
}

/** What came of the last key; whoever changed their mind hears nothing. */
const says = {
  sent: "Надіслано.",
  refused: "Телефон не дав надіслати. Ось інший шлях, поруч.",
  copied: "Скопійовано. Встав посилання в повідомлення.",
  stuck: "Телефон не дав скопіювати сам. Ось посилання:",
  saved: "Картинка в завантаженнях.",
} as const;

/**
 * The picture as it will be sent: the phone's own way to share, and always one more way beside it, for the phone may
 * have none. `words` go along with the picture: an invitation with its link.
 */
export function Letter(p: { card: Postcard; words?: string | undefined; onClose: () => void }) {
  const { card, words, onClose } = p;
  /** Drawn once: what happens behind the sheet meanwhile does not change it. */
  const what = useRef(card).current;
  const [first, setFirst] = useState(false);
  const [said, setSaid] = useState<keyof typeof says | null>(null);
  const known = "seal" in what || what.credit !== undefined;
  useEffect(() => {
    if (firstCard(known)) setFirst(true);
  }, [known]);
  const [made, setMade] = useState<{ file: File; url: string } | "failed" | null>(null);
  useEffect(() => {
    let gone = false;
    let url: string | null = null;
    paint(what)
      .then((blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setMade({ url, file: new File([blob], "atlas.jpg", { type: blob.type }) });
      })
      .catch(() => !gone && setMade("failed"));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [what]);
  const ready = made !== null && made !== "failed" ? made : null;
  // Only a page with a secure address may ask the phone to share.
  const sends = ready !== null && navigator.canShare?.({ files: [ready.file] });
  const send = async (file: File) => {
    setSaid(null);
    try {
      await navigator.share({ files: [file], ...(words ? { text: words } : {}) });
      setSaid("sent");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setSaid("refused");
    }
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("copied");
    } catch {
      setSaid("stuck");
    }
  };
  const look = (main: boolean) => `${main ? "fb-main" : "fb-quiet"} wide`;
  return (
    <Sheet
      title="Листівка"
      onClose={onClose}
      actions={
        ready && (
          <>
            <a
              className={words && sends ? "fb-round" : look(!sends && !words)}
              href={ready.url}
              download={ready.file.name}
              aria-label="Зберегти"
              onClick={() => setSaid("saved")}
            >
              {words && sends ? <Icon name="download" size={22} /> : "Зберегти"}
            </a>
            {words && (
              <button type="button" className={look(!sends)} onClick={() => void copy(words)}>
                {sends ? "Посилання" : "Взяти посилання"}
              </button>
            )}
            {sends && (
              <button type="button" className={look(true)} onClick={() => void send(ready.file)}>
                Надіслати
              </button>
            )}
          </>
        )
      }
    >
      {made === "failed" ? (
        <p>Листівка не намалювалася. Спробуй ще раз.</p>
      ) : (
        <img
          className="ui-letter"
          width={size.width}
          height={size.height}
          src={ready?.url ?? ("seal" in what ? undefined : what.art)}
          alt={ready ? `${what.title}. ${what.lines.join(" ")}` : "Малюємо…"}
        />
      )}
      {said ? (
        <p className="ui-letter-say" role="status">
          <b>{says[said]}</b>
          {said === "stuck" && (
            <input
              readOnly
              aria-label="Посилання"
              value={words?.match(/https?:\S+/)?.[0] ?? words}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </p>
      ) : words ? (
        <p className="ui-letter-say">Разом піде посилання у твій двір. Де стоїть замок, воно не каже.</p>
      ) : (
        first && (
          <p className="ui-letter-say">
            {known ? "Це місце знають усі. Де твій замок, листівка не каже." : "Де це було, листівка не каже."}
          </p>
        )
      )}
    </Sheet>
  );
}
