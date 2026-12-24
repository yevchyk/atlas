import type { PlayerNation } from "@atlas/shared";
import { useEffect, useState } from "react";
import { server } from "../battle3d/online/api";
import { portraitOf } from "../battle3d/portraits";

/** Who looks at the player from the corner of the map until heroes of their own can be chosen. */
const faces: Record<PlayerNation, string> = { volnytsia: "kozak", kniazivstvo: "druzhynnyk", zona: "stalker" };
const key = "atlas.nation";

function kept(): PlayerNation | null {
  try {
    const nation = localStorage.getItem(key);
    return nation && nation in faces ? (nation as PlayerNation) : null;
  } catch {
    return null;
  }
}

/** The player's face, by the nation they fight for. */
export function useFace(): string | null {
  const [nation, setNation] = useState(kept);
  useEffect(() => {
    server
      .army()
      .then((army) => {
        setNation(army.nation);
        if (army.nation) localStorage.setItem(key, army.nation);
      })
      .catch(() => undefined);
  }, []);
  return portraitOf(faces[nation ?? "volnytsia"]);
}
