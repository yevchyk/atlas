import type { ArmyView, PlayerNation } from "@atlas/shared";
import { useEffect, useState } from "react";
import { server } from "../battle3d/online/api";
import { portraitOf } from "../battle3d/portraits";

/** Faces a player can wear from the first day, by the nation they fight for; the first one is worn until another is chosen. */
export const faces: Record<PlayerNation, readonly string[]> = {
  volnytsia: ["kozak", "strilchynia", "vershnyk", "vidma", "mavka", "kharakternyk", "strilets"],
  kniazivstvo: ["polianytsia", "druzhynnyk", "luchnytsia", "vytiaz", "voievodynia"],
  zona: ["stalker", "shukachka", "pes", "vepr"],
};
const nationKey = "atlas.nation";
const faceKey = "atlas.face";

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A private window: the face is forgotten with it.
  }
};

/** Everybody whose face the player may wear: the people of the nation, and every beast they have beaten. */
export function facesOf(army: Pick<ArmyView, "nation" | "bestiary">): string[] {
  const beaten = Object.entries(army.bestiary).flatMap(([id, met]) => (met.won > 0 ? [id] : []));
  return [...new Set([...faces[army.nation ?? "volnytsia"], ...beaten])].filter((id) => portraitOf(id) !== null);
}

/** The face chosen together with the nation, before the map has opened. */
export const wearFace = (id: string): void => write(faceKey, id);

export interface Face {
  /** Whose captain the player is; null before the choice. */
  nation: PlayerNation | null;
  url: string | null;
  id: string;
  /** Whose faces can be worn; empty until the server has told. */
  among: readonly string[];
  wear: (id: string) => void;
}

/** The player's face in the corner of the map and on it. Chosen on the device: others do not see it. */
export function useFace(): Face {
  const [nation, setNation] = useState(() => read(nationKey) as PlayerNation | null);
  const [worn, setWorn] = useState(() => read(faceKey));
  const [among, setAmong] = useState<readonly string[]>([]);
  useEffect(() => {
    server
      .army()
      .then((army) => {
        setNation(army.nation);
        setAmong(facesOf(army));
        if (army.nation) write(nationKey, army.nation);
      })
      .catch(() => undefined);
  }, []);
  const own = (faces[nation ?? "volnytsia"] ?? faces.volnytsia)[0] as string;
  const id = worn && portraitOf(worn) ? worn : own;
  return {
    nation,
    id,
    // Before the choice nobody is shown: a stranger's face on the map is not the player.
    url: nation || worn ? portraitOf(id) : null,
    among,
    wear: (next) => {
      write(faceKey, next);
      setWorn(next);
    },
  };
}
