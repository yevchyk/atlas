import { useEffect, useRef, useState } from "react";
import { type Postcard, paint, size } from "./postcard";
import { Sheet } from "./Sheet";

/** The picture as it will be sent, and one key: the phone's own way to share, or the file itself. */
export function Letter({ card, onClose }: { card: Postcard; onClose: () => void }) {
  /** Drawn once: what happens behind the sheet meanwhile does not change it. */
  const what = useRef(card).current;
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
            onClick={() => navigator.share({ files: [ready.file] }).catch(() => undefined)}
          >
            Надіслати
          </button>
        ) : (
          <a className="fb-main wide" href={ready.url} download={ready.file.name}>
            Зберегти
          </a>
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
      <p className="ui-letter-say">Де це було, листівка не каже.</p>
    </Sheet>
  );
}
