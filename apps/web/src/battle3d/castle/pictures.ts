import { useEffect, useState } from "react";
import { boardOf } from "../../ui/art";

type Pictures<Name extends string> = Partial<Record<Name, HTMLImageElement>>;

/** Pictures for a canvas, loaded once. What could not be loaded is missing, and is asked for again next time. */
function pictures<Name extends string>(names: readonly Name[], urlOf: (name: Name) => string | null | undefined) {
  let ready: Promise<Pictures<Name>> | null = null;
  return (): Promise<Pictures<Name>> => {
    ready ??= Promise.all(
      names.map(async (name) => {
        const url = urlOf(name);
        if (!url) return null;
        const picture = new Image();
        picture.src = url;
        try {
          await picture.decode();
          return [name, picture] as const;
        } catch {
          return null;
        }
      }),
    ).then((all) => {
      const got = all.filter((one) => one !== null);
      if (got.length < names.length) ready = null;
      return Object.fromEntries(got) as Pictures<Name>;
    });
    return ready;
  };
}

/** The same painted surfaces the battle has, seen from straight above. */
const files = import.meta.glob("../art/textures/{grass,cobbles,dirt-road,roof-tiles-red,roof-slate-blue}.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;
const grounds = ["grass", "cobbles", "dirt-road", "roof-tiles-red", "roof-slate-blue"] as const;
export type Ground = (typeof grounds)[number];
export type Paints = Pictures<Ground>;
const loadPaints = pictures(
  grounds,
  (name) => Object.entries(files).find(([path]) => path.endsWith(`/${name}.webp`))?.[1],
);

/** What grows and lies around a castle. */
const lying = [
  "tree-linden",
  "tree-maple",
  "tree-oak",
  "tree-spruce",
  "bush-hazel",
  "bush-rose",
  "puddle",
  "leaves",
  "earth",
] as const;
export type Lying = (typeof lying)[number];
/** The pieces of a fort as Astra has painted them. */
const sprites = [
  ...lying,
  "archer-tower",
  "arrow",
  "cannon",
  "fence",
  "fence-broken",
  "fence-v",
  "gate",
  "gate-v",
  "keep",
  "moat",
  "moat-v",
  "post",
  "ruin",
  "trap",
] as const;
export type SpriteName = (typeof sprites)[number];
export type Sprites = Pictures<SpriteName>;
const loadSprites = pictures(sprites, boardOf);

/** Everything the plan is drawn with; null until it is here. */
export function useBoardPictures(): { paints: Paints; sprites: Sprites } | null {
  const [all, setAll] = useState<{ paints: Paints; sprites: Sprites } | null>(null);
  useEffect(() => {
    let gone = false;
    void Promise.all([loadPaints(), loadSprites()]).then(
      ([paints, loaded]) => !gone && setAll({ paints, sprites: loaded }),
    );
    return () => {
      gone = true;
    };
  }, []);
  return all;
}
