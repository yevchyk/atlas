import "../battle3d/battle3d.css";

/** Something did not come from the server: what happened, and a way to ask again. */
export function Alarm({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="fb-panel fb-trouble" role="alert">
      <p>{text}</p>
      {onRetry && (
        <button type="button" className="fb-main" onClick={onRetry}>
          Ще раз
        </button>
      )}
    </div>
  );
}
