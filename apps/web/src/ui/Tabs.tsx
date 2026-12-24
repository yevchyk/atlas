import "../battle3d/battle3d.css";
import "./ui.css";

/** Sides of one page. A number on a tab says that something waits there. */
export function Tabs<T extends string>(p: {
  label: string;
  tabs: Readonly<Record<T, string>>;
  at: T;
  badges?: Partial<Record<T, number>>;
  onGo: (tab: T) => void;
}) {
  return (
    <div className="fb-segment ui-tabs" role="tablist" aria-label={p.label}>
      {(Object.keys(p.tabs) as T[]).map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={tab === p.at}
          className={tab === p.at ? "on" : ""}
          onClick={() => p.onGo(tab)}
        >
          {p.tabs[tab]}
          {(p.badges?.[tab] ?? 0) > 0 && <i>{p.badges?.[tab]}</i>}
        </button>
      ))}
    </div>
  );
}
