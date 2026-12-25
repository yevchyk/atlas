import { type ReactNode, useEffect, useState } from "react";
import type { Roster } from "../data";
import { LivingPicture } from "../living/LivingPicture";
import { largePortraitOf } from "../portraits";

/** The one who waits there, over the whole page, as alive as on their card; the place itself while nobody is seen. */
export function Host({ id, known, place }: { id: string; known: Roster; place: ReactNode }) {
  const [large, setLarge] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    largePortraitOf(id)
      .then((url) => !gone && setLarge(url))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [id]);
  const url = large ?? known.portraits[id];
  return url ? <LivingPicture id={id} url={url} still={!large} /> : place;
}
