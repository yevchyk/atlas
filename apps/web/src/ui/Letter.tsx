import { useEffect, useRef, useState } from "react";
import { type Postcard, paint, size } from "./postcard";
import { Sheet } from "./Sheet";

const toldKey = "atlas.letter.told";
/** That a card keeps the place to itself is said with the first one; later it only takes the eye from the picture. */
function firstCard(): boolean {
  try {
    if (localStorage.getItem(toldKey)) return false;
    localStorage.setItem(toldKey, "1");
  } catch {
    // A private window is told every time.
  }
  return true;
}

/**
 * The picture as it will be sent, and one key: the phone's own way to share, or the file itself. `words` go along with
 * the picture: an invitation with its link.
 */
export function Letter(p: { card: Postcard; words?: string | undefined; onClose: () => void }) {
  const { card, words, onClose } = p;
  /** Drawn once: what happens behind the sheet meanwhile does not change it. */
  const what = useRef(card).current;
  const [first, setFirst] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (firstCard()) setFirst(true);
  }, []);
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
  return (
    <Sheet
      title="Листівка"
      onClose={onClose}
      actions={
        ready &&
        (sends ? (
          <button
            type="button"
            className="fb-main wide"
            onClick={() =>
              navigator.share({ files: [ready.file], ...(words ? { text: words } : {}) }).catch(() => undefined)
            }
          >
            Надіслати
          </button>
        ) : (
          <>
            <a className={`${words ? "fb-quiet" : "fb-main"} wide`} href={ready.url} download={ready.file.name}>
              Зберегти
            </a>
            {words && (
              <button
                type="button"
                className="fb-main wide"
                onClick={() =>
                  navigator.clipboard?.writeText(words).then(
                    () => setCopied(true),
                    () => undefined,
                  )
                }
              >
                {copied ? "Скопійовано" : "Взяти посилання"}
              </button>
            )}
          </>
        ))
      }
    >
      {made === "failed" ? (
        <p>Листівка не намалювалася. Спробуй ще раз.</p>
      ) : (
        <img
          className="ui-letter"
          width={size.width}
          height={size.height}
          src={ready?.url ?? what.art}
          alt={ready ? `${what.title}. ${what.lines.join(" ")}` : "Малюємо…"}
        />
      )}
      {words ? (
        <p className="ui-letter-say">Разом піде посилання у твій двір. Де стоїть замок, воно не каже.</p>
      ) : (
        first && <p className="ui-letter-say">Де це було, листівка не каже.</p>
      )}
    </Sheet>
  );
}
