import type { ProblemReportView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../battle3d/icons";
import { troubleText } from "./trouble";
import "../battle3d/battle3d.css";
import "./report.css";

/** #/reports: what players have written, for admins. */
export function ReportsPage() {
  const [list, setList] = useState<ProblemReportView[] | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ reports: ProblemReportView[] }>("/admin/reports").then(
      ({ reports }) => setList(reports),
      (error: unknown) => setSaid(troubleText(error)),
    );
  }, []);
  useEffect(load, [load]);
  const mark = (r: ProblemReportView) =>
    api(`/admin/reports/${r.id}`, { method: "PUT", body: { done: !r.done } }).then(load, (error: unknown) =>
      setSaid(troubleText(error)),
    );
  return (
    <main className="fb rp-page">
      <header>
        <a className="fb-round" href="#/" aria-label="До мапи">
          <Icon name="back" />
        </a>
        <h1>Повідомлення гравців</h1>
      </header>
      {said && <p role="alert">{said}</p>}
      {list?.length === 0 && <p className="ui-panel">Поки ніхто нічого не писав.</p>}
      <ul>
        {(list ?? []).map((r) => (
          <li key={r.id} className={`ui-panel ${r.done ? "done" : ""}`}>
            <b>
              {r.player}, {new Date(r.at).toLocaleString("uk-UA")}
            </b>
            <p>{r.text}</p>
            <small>
              {r.screen || "#/"} · {r.device}
            </small>
            <button type="button" className="fb-quiet" onClick={() => void mark(r)}>
              {r.done ? "Повернути" : "Розібрано"}
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
