import type { WonderView } from "@atlas/shared";
import { useEffect, useState } from "react";
import { server } from "../battle3d/online/api";

const none: readonly WonderView[] = [];

/** Real places that still have a house for the player. They do not move: asked once, when the map opens. */
export function useWonders(ready: boolean): readonly WonderView[] {
  const [list, setList] = useState(none);
  useEffect(() => {
    if (!ready) return;
    server.wonders().then(
      ({ wonders }) => setList(wonders.filter((w) => w.at && w.gives)),
      (error: unknown) => console.warn("wonders failed", error),
    );
  }, [ready]);
  return list;
}
