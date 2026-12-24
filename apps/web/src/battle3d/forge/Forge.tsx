import { type BakedModel, type ClipName, nationPalettes, paletteOf } from "@atlas/models";
import {
  type BeastBuild,
  beastBuildSchema,
  beastSpecies,
  birdBuildSchema,
  type HumanPlace,
  humanBuildSchema,
  humanParts,
  humanPlaces,
  type ModelRecipe,
  modelRecipeSchema,
  modelSlotIds,
  nationIds,
  terrainIds,
} from "@atlas/shared";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { troubleText } from "../../ui/trouble";
import { dwellings, loadFighters, type OwnFighter, portraitOf, recipeList, saveFighters, troopList } from "../data";
import { Icon } from "../icons";
import { nations, terrains } from "../words";
import { randomFighter } from "./random";
import { Stage } from "./stage";
import { readSkin, skinTemplate } from "./template";
import {
  beastChoices,
  beastSlides,
  birdSlides,
  clips,
  humanSlides,
  partName,
  places,
  type Slide,
  slots,
  species,
  surfaces,
} from "./words";
import "../battle3d.css";
import "./forge.css";

const tabs = {
  base: "Основа",
  body: "Тіло",
  parts: "Речі",
  colors: "Кольори",
  skin: "Текстура",
  army: "Військо",
} as const;
type Tab = keyof typeof tabs;

/** Troop whose strength and class a recipe takes until the admin chooses another. */
const troopOf = (recipeId: string) => troopList.find((t) => t.model === recipeId)?.id ?? "kozak";
const newId = () => `own-${Date.now().toString(36)}`;

function startFrom(recipe: ModelRecipe): OwnFighter {
  return {
    recipe: structuredClone({ ...recipe, id: newId(), creatures: [] }),
    base: troopOf(recipe.id),
    source: { kind: "map", terrain: ["meadow"] },
  };
}

/** Where the forge keeps its fighters. */
export interface ForgeStore {
  list: readonly OwnFighter[];
  /** Answers with the new list; an error says why it was not saved. */
  save: (fighter: OwnFighter) => Promise<readonly OwnFighter[]>;
  drop: (id: string) => Promise<readonly OwnFighter[]>;
}

/** The Lab and the demo keep fighters in the browser. */
const onDevice: ForgeStore = {
  get list() {
    return loadFighters();
  },
  async save(fighter) {
    const list = [...loadFighters().filter((f) => f.recipe.id !== fighter.recipe.id), fighter];
    if (!saveFighters(list)) throw new Error("У браузері бракує місця");
    return list;
  },
  async drop(id) {
    const list = loadFighters().filter((f) => f.recipe.id !== id);
    saveFighters(list);
    return list;
  },
};

/**
 * The forge: an admin assembles a fighter out of parts and says where players get it.
 * Players never see this page; they meet the fighter on the map or in a building of their nation.
 */
export function Forge({ onTry, store = onDevice }: { onTry: (fighter: OwnFighter) => void; store?: ForgeStore }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const [draft, setDraft] = useState<OwnFighter>(() =>
    startFrom(recipeList.find((r) => r.id === "kozak") as ModelRecipe),
  );
  const [past, setPast] = useState<OwnFighter[]>([]);
  const [saved, setSaved] = useState<readonly OwnFighter[]>(() => store.list);
  const [tab, setTab] = useState<Tab>("base");
  const [clip, setClip] = useState<ClipName>("idle");
  const [squad, setSquad] = useState(false);
  const [mixed, setMixed] = useState(false);
  const [model, setModel] = useState<BakedModel | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const { recipe } = draft;

  /** One change. Slides call it many times a second, so quick steps of one kind share a place in the history. */
  const lastStep = useRef({ kind: "", at: 0 });
  const change = useCallback((next: (d: OwnFighter) => OwnFighter, kind = "") => {
    setDraft((d) => {
      const made = next(d);
      const at = performance.now();
      const same = kind !== "" && lastStep.current.kind === kind && at - lastStep.current.at < 900;
      lastStep.current = { kind, at };
      if (!same) setPast((p) => [...p.slice(-39), d]);
      return made;
    });
  }, []);
  const edit = useCallback(
    (next: (r: ModelRecipe) => ModelRecipe, kind = "") => change((d) => ({ ...d, recipe: next(d.recipe) }), kind),
    [change],
  );

  useEffect(() => {
    if (!canvas.current) return;
    try {
      stage.current = new Stage(canvas.current);
    } catch {
      setBroken(true);
      return;
    }
    if (import.meta.env.DEV) Object.assign(window, { forge: stage.current });
    return () => {
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);

  // Shape: everything but colours, name and skin asks for a new mesh.
  const { palette: _p, name: _n, nation: _c, skin: _s, ...form } = recipe;
  const shape = JSON.stringify(form);
  const latest = useRef(recipe);
  latest.current = recipe;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shape` is the recipe without its colours
  useEffect(() => {
    // Slides move faster than meshes are built: build after the finger rests for a moment.
    const t = setTimeout(() => {
      const parsed = modelRecipeSchema.safeParse(latest.current);
      if (!parsed.success || !stage.current) return;
      setModel(stage.current.show(parsed.data));
      stage.current.paint(parsed.data);
    }, 60);
    return () => clearTimeout(t);
  }, [shape]);
  useEffect(() => stage.current?.paint(recipe), [recipe]);
  useEffect(() => {
    stage.current?.wear(draft.skin ?? null).catch(() => setSaid("Картинка не відкрилась"));
  }, [draft.skin]);
  useEffect(() => stage.current?.play(clip), [clip]);
  const troop = troopList.find((t) => t.id === draft.base);
  useEffect(() => {
    stage.current?.setSquad(squad ? Math.min(24, troop?.count ?? 1) : 0, (troop?.spacing ?? 140) / 100);
  }, [squad, troop]);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 2400);
    return () => clearTimeout(t);
  }, [said]);

  const undo = () => {
    const back = past.at(-1);
    if (!back) return;
    setPast((p) => p.slice(0, -1));
    setDraft(back);
  };
  const withPortrait = (): OwnFighter => ({ ...draft, portrait: stage.current?.portrait() });
  const keep = (work: Promise<readonly OwnFighter[]>, done: string) =>
    work.then(
      (list) => {
        setSaved(list);
        setSaid(done);
      },
      (error: unknown) => setSaid(troubleText(error)),
    );
  const save = () => keep(store.save(withPortrait()), "Збережено. Гравці побачать його у «Війську»");
  const drop = (id: string) => keep(store.drop(id), "Прибрано");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(modelRecipeSchema.parse(recipe), null, 2));
      setSaid("Рецепт скопійовано");
    } catch {
      setSaid("Браузер не дав скопіювати");
    }
  };

  return (
    <div className="fg">
      <div className="fg-stage">
        <canvas ref={canvas} aria-label="Боєць у 3D" />
        {broken && <p className="fg-broken">Цей пристрій не показує 3D.</p>}
        <div className="fg-clips">
          {(Object.keys(clips) as ClipName[]).map((c) => (
            <button key={c} type="button" className={c === clip ? "on" : ""} onClick={() => setClip(c)}>
              {clips[c]}
            </button>
          ))}
        </div>
        <div className="fg-tools">
          <button type="button" className={`fb-pill ${squad ? "on" : ""}`} onClick={() => setSquad(!squad)}>
            Загін
          </button>
          <button
            type="button"
            className="fb-pill"
            onClick={() => change((d) => ({ ...d, recipe: randomFighter(d.recipe) }))}
          >
            Навмання
          </button>
          <button type="button" className="fb-pill" disabled={past.length === 0} onClick={undo}>
            Назад
          </button>
        </div>
        {said && (
          <div className="fb-toast fg-said" role="status">
            {said}
          </div>
        )}
      </div>

      <div className="fg-side">
        <div className="fg-name">
          <input
            value={recipe.name}
            maxLength={40}
            aria-label="Ім'я бійця"
            onChange={(e) => edit((r) => ({ ...r, name: e.target.value }), "name")}
          />
          <button type="button" className="fb-main" disabled={recipe.name.trim() === ""} onClick={save}>
            Зберегти
          </button>
        </div>
        <div className="fg-tabs" role="tablist">
          {(Object.keys(tabs) as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === tab}
              className={t === tab ? "on" : ""}
              onClick={() => setTab(t)}
            >
              {tabs[t]}
            </button>
          ))}
        </div>
        <div className="fg-body" role="tabpanel">
          {tab === "base" && (
            <>
              {saved.length > 0 && (
                <Part name="Твої бійці">
                  <div className="fb-beasts">
                    {saved.map((f) => (
                      <div key={f.recipe.id} className="fg-own">
                        <Card name={f.recipe.name} url={f.portrait ?? null} onTap={() => change(() => f)} />
                        <button
                          type="button"
                          className="fg-drop"
                          aria-label={`Прибрати: ${f.recipe.name}`}
                          onClick={() => drop(f.recipe.id)}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </Part>
              )}
              {nationIds.map((n) => (
                <Part key={n} name={nations[n]}>
                  <div className="fb-beasts">
                    {recipeList
                      .filter((r) => r.nation === n)
                      .map((r) => (
                        <Card
                          key={r.id}
                          name={r.name}
                          url={portraitOf(r.id)}
                          onTap={() => change(() => startFrom(r))}
                        />
                      ))}
                  </div>
                </Part>
              ))}
            </>
          )}
          {tab === "body" && <Body recipe={recipe} edit={edit} />}
          {tab === "parts" && <Parts recipe={recipe} edit={edit} mixed={mixed} setMixed={setMixed} />}
          {tab === "colors" && (
            <>
              <Part name="Барви народу">
                <Chips
                  all={nationIds}
                  name={(n) => nations[n]}
                  on={(n) => recipe.nation === n}
                  tap={(n) => edit((r) => ({ ...r, nation: n, palette: {} }))}
                />
              </Part>
              <Part name="Окремо">
                <div className="fg-colors">
                  {modelSlotIds.map((s) => {
                    const own = recipe.palette[s];
                    return (
                      <label key={s} className={own ? "own" : ""}>
                        <input
                          type="color"
                          value={paletteOf(recipe)[s]}
                          onChange={(e) =>
                            edit((r) => ({ ...r, palette: { ...r.palette, [s]: e.target.value } }), `color-${s}`)
                          }
                        />
                        <span>{slots[s]}</span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="fb-quiet"
                  onClick={() =>
                    edit((r) => ({
                      ...r,
                      palette: Object.fromEntries(modelSlotIds.map((s) => [s, shift(nationPalettes[r.nation][s])])),
                    }))
                  }
                >
                  Перемішати відтінки
                </button>
              </Part>
            </>
          )}
          {tab === "skin" && (
            <>
              <p className="fg-hint">
                Візьми викрійку, розмалюй частини й поклади картинку назад. Де прозоро, там лишається колір із палітри.
              </p>
              <div className="fg-row">
                <button
                  type="button"
                  className="fb-quiet"
                  disabled={!model}
                  onClick={() => model && setSheet(skinTemplate(model).toDataURL("image/png"))}
                >
                  Показати викрійку
                </button>
                <label className="fb-quiet fg-file">
                  Покласти текстуру
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const skin = await readSkin(file);
                        change((d) => ({ ...d, skin }));
                      } catch {
                        setSaid("Картинка не відкрилась");
                      }
                    }}
                  />
                </label>
                {draft.skin && (
                  <button type="button" className="fb-quiet" onClick={() => change(({ skin: _, ...d }) => d)}>
                    Зняти
                  </button>
                )}
              </div>
              {(sheet || draft.skin) && <img className="fg-sheet" src={sheet ?? draft.skin} alt="Викрійка бійця" />}
              {sheet && <p className="fg-hint">Збережи картинку довгим дотиком або правою кнопкою.</p>}
            </>
          )}
          {tab === "army" && (
            <>
              <Part name="Б'ється як">
                <select value={draft.base} onChange={(e) => change((d) => ({ ...d, base: e.target.value }))}>
                  {troopList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {troop && (
                  <p className="fg-hint">
                    У загоні {troop.count}. Здоров'я {troop.hp}, удар {troop.power}, захист {troop.defense}, швидкість{" "}
                    {troop.speed}.
                  </p>
                )}
              </Part>
              <SourceOf draft={draft} change={change} />
              <div className="fg-row">
                <button type="button" className="fb-main" onClick={() => onTry(withPortrait())}>
                  Випробувати в бою
                </button>
                <button type="button" className="fb-quiet" onClick={copy}>
                  Скопіювати рецепт
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** A little lighter or darker, a little to the side: the colours stay a family. */
function shift(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const k = 0.8 + Math.random() * 0.45;
  const channel = (at: number) =>
    Math.min(255, Math.max(0, Math.round(((n >> at) & 255) * k + (Math.random() - 0.5) * 36)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

type Edit = (next: (r: ModelRecipe) => ModelRecipe, kind?: string) => void;

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="fg-part">
      <h3>{name}</h3>
      {children}
    </section>
  );
}

function Card({ name, url, onTap }: { name: string; url: string | null; onTap: () => void }) {
  return (
    <button type="button" className="fb-card" onClick={onTap}>
      {url ? <img src={url} alt="" loading="lazy" draggable={false} /> : <span className="fb-card-blank">{name}</span>}
      <span className="fb-card-foot">
        <small>{name}</small>
      </span>
    </button>
  );
}

function Chips<T extends string>(p: {
  all: readonly T[];
  name: (id: T) => string;
  on: (id: T) => boolean;
  tap: (id: T) => void;
}) {
  return (
    <div className="fg-chips">
      {p.all.map((id) => (
        <button
          key={id}
          type="button"
          className={p.on(id) ? "on" : ""}
          aria-pressed={p.on(id)}
          onClick={() => p.tap(id)}
        >
          {p.name(id)}
        </button>
      ))}
    </div>
  );
}

function Slides<T extends object>(p: { list: Slide<T>[]; of: T; set: (key: string, value: number) => void }) {
  return (
    <div className="fg-slides">
      {p.list.map((s) => {
        const value = p.of[s.key as keyof T] as number;
        return (
          <label key={s.key}>
            <span>{s.name}</span>
            <output>{value.toFixed(2)}</output>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={value}
              onChange={(e) => p.set(s.key, Number(e.target.value))}
            />
          </label>
        );
      })}
    </div>
  );
}

const forms = { human: "людина", rider: "вершник", beast: "звір", bird: "птаство" } as const;
type Form = keyof typeof forms;
const formOf = (r: ModelRecipe): Form => (r.bird ? "bird" : r.beast ? (r.human ? "rider" : "beast") : "human");

/** The same recipe on another kind of body; what both have in common stays. */
function reshape(r: ModelRecipe, form: Form): ModelRecipe {
  const { human, beast, bird, ...rest } = r;
  const man = human ?? {
    build: humanBuildSchema.parse({}),
    parts: { torso: "shirt", legs: "trousers", feet: "boots" },
  };
  if (form === "bird") return { ...rest, broom: false, bird: bird ?? birdBuildSchema.parse({ kind: "crow" }) };
  if (form === "human") return { ...rest, human: man };
  if (form === "beast") return { ...rest, broom: false, beast: beast ?? beastBuildSchema.parse({ species: "wolf" }) };
  return {
    ...rest,
    broom: false,
    human: man,
    beast: beast ?? beastBuildSchema.parse({ species: "horse", tack: "saddle" }),
  };
}

function Body({ recipe, edit }: { recipe: ModelRecipe; edit: Edit }) {
  const { human, beast, bird } = recipe;
  const build = <K extends string>(key: K, value: unknown, kind = "") =>
    edit((r) => (r.human ? { ...r, human: { ...r.human, build: { ...r.human.build, [key]: value } } } : r), kind);
  const animal = (key: string, value: unknown, kind = "") =>
    edit((r) => (r.beast ? { ...r, beast: { ...r.beast, [key]: value } as BeastBuild } : r), kind);
  return (
    <>
      <Part name="Хто це">
        <Chips
          all={Object.keys(forms) as Form[]}
          name={(f) => forms[f]}
          on={(f) => formOf(recipe) === f}
          tap={(f) => edit((r) => reshape(r, f))}
        />
      </Part>
      {human && (
        <Part name={beast ? "Вершник" : "Тіло"}>
          <Chips
            all={["male", "female"] as const}
            name={(s) => (s === "male" ? "чоловік" : "жінка")}
            on={(s) => human.build.sex === s}
            tap={(s) =>
              edit((r) => {
                if (!r.human) return r;
                const parts = { ...r.human.parts };
                // A moustache does not follow into the other body, and neither does the braid of a warrior.
                if (s === "female") {
                  delete parts.beard;
                  parts.hair = ["braid", "long"];
                }
                return { ...r, human: { build: { ...r.human.build, sex: s }, parts } };
              })
            }
          />
          <Chips
            all={Object.keys(surfaces) as Array<keyof typeof surfaces>}
            name={(s) => surfaces[s]}
            on={(s) => human.build.surface === s}
            tap={(s) => build("surface", s)}
          />
          {!beast && (
            <Chips
              all={["ground", "broom"] as const}
              name={(b) => (b === "broom" ? "на мітлі" : "на землі")}
              on={(b) => recipe.broom === (b === "broom")}
              tap={(b) => edit((r) => ({ ...r, broom: b === "broom" }))}
            />
          )}
          <Slides list={humanSlides} of={human.build} set={(k, v) => build(k, v, `human-${k}`)} />
        </Part>
      )}
      {beast && (
        <Part name={human ? "Під вершником" : "Тіло"}>
          <Chips
            all={beastSpecies}
            name={(s) => species[s]}
            on={(s) => beast.species === s}
            tap={(s) => animal("species", s)}
          />
          <Slides list={beastSlides} of={beast} set={(k, v) => animal(k, v, `beast-${k}`)} />
          <h4>Голів</h4>
          <Chips
            all={["1", "2", "3"] as const}
            name={(n) => n}
            on={(n) => beast.heads === Number(n)}
            tap={(n) => animal("heads", Number(n))}
          />
          {(Object.keys(beastChoices) as Array<keyof typeof beastChoices>).map((key) => {
            const choice = beastChoices[key];
            const names: Record<string, string> = choice.options;
            return (
              <div key={key}>
                <h4>{choice.name}</h4>
                <Chips
                  all={Object.keys(names)}
                  name={(o) => names[o] ?? o}
                  on={(o) => beast[key] === o}
                  tap={(o) => animal(key, o)}
                />
              </div>
            );
          })}
        </Part>
      )}
      {bird && (
        <Part name="Тіло">
          <Chips
            all={["crow", "bat"] as const}
            name={(k) => (k === "crow" ? "крук" : "кажан")}
            on={(k) => bird.kind === k}
            tap={(k) => edit((r) => ({ ...r, bird: { ...bird, kind: k } }))}
          />
          <Slides
            list={birdSlides}
            of={bird}
            set={(k, v) => edit((r) => (r.bird ? { ...r, bird: { ...r.bird, [k]: v } } : r), `bird-${k}`)}
          />
        </Part>
      )}
    </>
  );
}

function Parts(p: { recipe: ModelRecipe; edit: Edit; mixed: boolean; setMixed: (on: boolean) => void }) {
  const { recipe, edit, mixed, setMixed } = p;
  const { human } = recipe;
  if (!human) return <p className="fg-hint">Речі носять лише люди. Зміни тіло на «людина» або «вершник».</p>;
  const now = (place: HumanPlace): string[] => {
    const choice = human.parts[place];
    return choice === undefined ? [humanParts[place][0]] : Array.isArray(choice) ? choice : [choice];
  };
  const tap = (place: HumanPlace, id: string) =>
    edit((r) => {
      if (!r.human) return r;
      const old = now(place);
      const next = !mixed ? [id] : old.includes(id) ? old.filter((x) => x !== id) : [...old, id].slice(-4);
      const value = next.length === 0 ? [id] : next;
      const parts = { ...r.human.parts, [place]: value.length === 1 ? value[0] : value } as typeof r.human.parts;
      return { ...r, human: { ...r.human, parts } };
    });
  return (
    <>
      <label className="fg-check">
        <input type="checkbox" checked={mixed} onChange={(e) => setMixed(e.target.checked)} />
        <span>Кілька на вибір, щоб у загоні всі були різні</span>
      </label>
      {humanPlaces.map((place) => (
        <Part key={place} name={places[place]}>
          <Chips
            all={humanParts[place] as readonly string[]}
            name={partName}
            on={(id) => now(place).includes(id)}
            tap={(id) => tap(place, id)}
          />
        </Part>
      ))}
    </>
  );
}

function SourceOf({
  draft,
  change,
}: {
  draft: OwnFighter;
  change: (next: (d: OwnFighter) => OwnFighter, kind?: string) => void;
}) {
  const source = draft.source ?? { kind: "map", terrain: ["meadow"] };
  const at = source.kind === "map" ? source.terrain : [];
  return (
    <Part name="Звідки в гравця">
      <Chips
        all={["map", "building"] as const}
        name={(k) => (k === "map" ? "зустріти на мапі" : "з будівлі фракції")}
        on={(k) => source.kind === k}
        tap={(k) =>
          change((d) => ({
            ...d,
            source:
              k === "map" ? { kind: k, terrain: ["meadow"] } : { kind: k, dwelling: dwellings[0]?.id ?? "", perDay: 4 },
          }))
        }
      />
      {source.kind === "map" ? (
        <Chips
          all={terrainIds}
          name={(t) => terrains[t]}
          on={(t) => at.includes(t)}
          tap={(t) => {
            const next = at.includes(t) ? at.filter((x) => x !== t) : [...at, t];
            if (next.length > 0) change((d) => ({ ...d, source: { kind: "map", terrain: next } }));
          }}
        />
      ) : (
        <>
          <select
            value={source.dwelling}
            onChange={(e) => change((d) => ({ ...d, source: { ...source, dwelling: e.target.value } }))}
          >
            {dwellings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}, {nations[b.nation]}
              </option>
            ))}
          </select>
          <Slides
            list={[{ key: "perDay", name: "Бійців на день", min: 1, max: 24, step: 1 }]}
            of={source}
            set={(_, v) => change((d) => ({ ...d, source: { ...source, perDay: v } }), "per-day")}
          />
        </>
      )}
    </Part>
  );
}
