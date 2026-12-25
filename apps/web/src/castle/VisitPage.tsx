import type { YardView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Alarm } from "../ui/Alarm";
import { hrefOf } from "../ui/GameNav";
import { troubleText } from "../ui/trouble";
import { useKnown } from "./known";
import { TownWait } from "./TownWait";
import { Visit } from "./Visit";

const go = (hash: string) => {
  window.location.hash = hash;
};

/** #/castle/guest/<castle>: somebody's yard, as the server lets a guest see it. */
export function VisitPage({ id }: { id: string }) {
  const { from } = useKnown();
  const [yard, setYard] = useState<YardView | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(() => {
    setMessage(null);
    api<YardView>(`/castles/${encodeURIComponent(id)}/yard`).then(
      // At home nobody is a guest.
      (view) => (view.mine ? go(hrefOf.castle) : setYard(view)),
      (error: unknown) => setMessage(troubleText(error)),
    );
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!message || !yard) return;
    const timer = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [message, yard]);

  const leave = (present: string) => {
    setBusy(true);
    api<YardView>(`/castles/${encodeURIComponent(id)}/presents`, { method: "POST", body: { present } })
      .then(setYard, (error: unknown) => setMessage(troubleText(error)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="fb fb-hall">
      {yard ? (
        <Visit
          yard={yard}
          from={from}
          busy={busy}
          message={message}
          onPresent={leave}
          onDuel={() => go(`#/battles/duel/${id}`)}
          onSiege={yard.siege ? () => go(`#/battles/castle/${id}`) : undefined}
          onBack={() => go(hrefOf.map)}
        />
      ) : message ? (
        <div className="fb-hall-body">
          <Alarm text={message} onRetry={load} />
        </div>
      ) : (
        <section className="town">
          <TownWait share={0} />
        </section>
      )}
    </div>
  );
}
