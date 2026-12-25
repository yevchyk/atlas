import type { BandView } from "@atlas/shared";
import { Ring } from "../ui/Ring";
import type { Roster } from "./data";

/** Squads as faces in a row, with the number of fighters under each. */
export function Faces(p: {
  squads: ReadonlyArray<{ troop: string; count: number; band?: string | undefined; name?: string }>;
  bands?: readonly BandView[];
  known: Roster;
  side: "own" | "foe";
}) {
  return (
    <ul className="fb-ring-row">
      {p.squads.map((s, i) => {
        const name = s.name ?? p.bands?.find((b) => b.id === s.band)?.name ?? p.known.troops[s.troop]?.name;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same fighters may stand in the list twice
          <li key={`${s.troop}-${i}`} title={name}>
            <Ring url={p.known.portraits[s.troop]} side={p.side} />
            <b>
              <span className="ui-unseen">{name} </span>
              {s.count}
            </b>
          </li>
        );
      })}
    </ul>
  );
}
