import { type FieldEvent, type FieldView, type Squad, zealOf } from "@atlas/battle/field";
import { Trail } from "./trail";
import type { FarPlace, TagPlace } from "./view";

export interface TagInfo {
  squad: Squad;
  own: boolean;
  count: number;
  /** svg markup of the class icon. */
  icon: string;
  name: string;
  /** The squad has a name of its own. */
  named: boolean;
}

interface Tag {
  root: HTMLButtonElement;
  count: HTMLElement;
  morale: HTMLElement;
  aim: HTMLElement;
  text: string;
  y: number;
  /** How many were seen the last time, and how many have fallen since the last number over the squad. */
  seen: number;
  fallen: number;
}

/** The room one label takes on the screen, pixels. */
const WIDE = 34;
const TALL = 45;
/** Fewer than this share of a squad fall unnoticed until there are more of them, percent. */
const NOTED = 4;
/** A blow that takes so much of a squad at once is a hard one, percent. */
const HARD = 15;
/** Nearer than this nobody counts metres. */
const CLOSE = 20;

/** What the spell in the hand would do to those around a squad. */
export interface TagAim {
  text: string;
  /** The best place of all, or one where friends would be hurt too. */
  tone: "best" | "plain" | "own";
}

/**
 * Labels over squads: a class icon, how many are left and their morale. They move every frame,
 * so they are kept out of React and only get a new `transform`.
 */
export class Tags {
  private tags = new Map<string, Tag>();
  private info = new Map<string, TagInfo>();
  chosen = new Set<string>();
  /** The one a lesson is about. */
  guide: string | null = null;
  /** While a spell is aimed: what it would do, by squad. */
  aims: ReadonlyMap<string, TagAim> = new Map();

  /** Where the flags of the enemy were in the last moment. */
  private trail = new Trail();

  private far: { root: HTMLButtonElement; arrow: HTMLElement; text: HTMLElement; id: string } | null = null;

  constructor(
    private readonly layer: HTMLElement,
    private readonly onTap: (id: string) => void,
    private readonly onFar: (id: string) => void,
  ) {}

  /** The sign that shows where the enemy is while none of them is on the screen. */
  point(place: FarPlace | null): void {
    if (!this.far) {
      if (!place) return;
      const root = document.createElement("button");
      root.type = "button";
      root.className = "fb-far";
      root.innerHTML = "<i></i><span></span>";
      root.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.far) this.onFar(this.far.id);
      });
      this.layer.append(root);
      const [arrow, text] = [root.querySelector("i") as HTMLElement, root.querySelector("span") as HTMLElement];
      this.far = { root, arrow, text, id: place.id };
    }
    const { far } = this;
    far.root.hidden = !place;
    if (!place) return;
    far.id = place.id;
    const text = place.metres < CLOSE ? "Ворог поруч" : `Ворог ${place.metres} м`;
    if (far.text.textContent !== text) far.text.textContent = text;
    far.arrow.style.transform = `rotate(${place.angle.toFixed(2)}rad)`;
    far.root.style.transform = `translate(${place.x.toFixed(1)}px, ${place.y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  private make(id: string, info: TagInfo): Tag {
    const root = document.createElement("button");
    root.type = "button";
    root.className = `fb-tag ${info.own ? "own" : "foe"}${info.named ? " named" : ""}`;
    root.setAttribute("aria-label", info.name);
    root.innerHTML = `<span class="fb-tag-cloth">${info.icon}<b></b><span class="fb-tag-morale"><i></i></span></span><em class="fb-tag-aim" hidden></em>`;
    root.addEventListener("click", (e) => {
      e.stopPropagation();
      this.onTap(id);
    });
    this.layer.append(root);
    const find = (q: string) => root.querySelector(q) as HTMLElement;
    const tag: Tag = {
      root,
      count: find("b"),
      morale: find("i"),
      aim: find("em"),
      text: "",
      y: 0,
      seen: info.count,
      fallen: 0,
    };
    this.tags.set(id, tag);
    return tag;
  }

  sync(list: readonly TagInfo[], battle: FieldView): void {
    this.info = new Map(list.map((i) => [i.squad.id, i]));
    for (const i of list) {
      const { squad } = i;
      const tag = this.tags.get(squad.id) ?? this.make(squad.id, i);
      this.strike(tag, i);
      const mood =
        squad.status === "fleeing" ? "fleeing" : squad.morale < 3000 ? "shaken" : squad.fighting ? "fighting" : "calm";
      const busy = Boolean(squad.fighting || squad.shooting);
      const lit = squad.status === "line" && busy && zealOf(battle, squad).blows > 0;
      const aim = this.aims.get(squad.id);
      const left = Math.round((50 * squad.hp) / squad.maxHp) * 2;
      const text = `${i.count}|${left}|${Math.round(squad.morale / 200)}|${mood}|${lit}|${this.chosen.has(squad.id)}|${this.guide === squad.id}|${aim?.text}|${aim?.tone}`;
      if (text === tag.text) continue;
      tag.text = text;
      tag.count.textContent = String(i.count);
      tag.morale.style.width = `${Math.max(3, squad.morale / 100)}%`;
      // The cloth says it even where the number stays: one giant can be half dead.
      tag.root.style.setProperty("--spent", `${100 - left}%`);
      tag.root.dataset.mood = mood;
      tag.root.classList.toggle("chosen", this.chosen.has(squad.id));
      tag.root.classList.toggle("guide", this.guide === squad.id);
      tag.root.classList.toggle("lead", squad.hero !== null);
      tag.root.classList.toggle("lit", lit);
      tag.aim.hidden = !aim;
      if (aim) {
        tag.aim.textContent = aim.text;
        tag.aim.dataset.tone = aim.tone;
      }
    }
  }

  /** The fallen are seen: a number flies up from the squad. One at a time, small losses wait for each other. */
  private strike(tag: Tag, { count }: TagInfo): void {
    tag.fallen = Math.max(0, tag.fallen + tag.seen - count);
    tag.seen = count;
    const share = (100 * tag.fallen) / Math.max(1, count + tag.fallen);
    if (tag.fallen === 0 || share < NOTED || tag.root.querySelector(".fb-hit")) return;
    const hit = document.createElement("span");
    hit.className = share >= HARD ? "fb-hit hard" : "fb-hit";
    hit.textContent = `−${tag.fallen}`;
    // By the clock: with less motion there is no end of an animation to wait for.
    setTimeout(() => hit.remove(), 1100);
    tag.root.append(hit);
    tag.fallen = 0;
  }

  /** What the last tick has brought to those who have labels. */
  tell(events: readonly FieldEvent[]): void {
    for (const e of events) if (e.type === "clash" && e.side !== "front") this.blow(e.b, e.side);
  }

  /** A blow into a side or a back is worth more than any number: it is named over the squad that takes it. */
  private blow(id: string, side: "flank" | "rear"): void {
    const tag = this.tags.get(id);
    if (!tag || tag.root.querySelector(".fb-blow")) return;
    const word = document.createElement("span");
    word.className = "fb-blow";
    word.textContent = side === "rear" ? "у спину!" : "збоку!";
    setTimeout(() => word.remove(), 2400);
    tag.root.append(word);
  }

  /** The enemy whose flag stood under this pixel of the page a moment ago. */
  was(x: number, y: number): string | null {
    const { left, top } = this.layer.getBoundingClientRect();
    const id = this.trail.was(x - left, y - top, performance.now());
    return id && this.info.has(id) ? id : null;
  }

  /** Puts the labels on their places; those that would cover each other step up. */
  place(places: readonly TagPlace[]): void {
    const taken: Array<{ x: number; y: number }> = [];
    const now = performance.now();
    this.trail.turn(now);
    const order = [...places].sort(
      (a, b) => Number(this.chosen.has(b.id)) - Number(this.chosen.has(a.id)) || b.y - a.y,
    );
    for (const p of order) {
      const tag = this.tags.get(p.id);
      if (!tag) continue;
      const known = this.info.get(p.id);
      const shown = p.shown && known !== undefined && known.count > 0;
      if (tag.root.hidden === shown) tag.root.hidden = !shown;
      if (!shown) continue;
      let y = p.y;
      for (let round = 0; round < 5; round++) {
        const hit = taken.find((t) => Math.abs(t.x - p.x) < WIDE && Math.abs(t.y - y) < TALL);
        if (!hit) break;
        y = hit.y - TALL;
      }
      taken.push({ x: p.x, y });
      // Steps aside smoothly, follows the squad at once.
      const lift = y - p.y;
      tag.y += (lift - tag.y) * 0.2;
      if (!known.own) this.trail.leave(p.id, p.x, p.y + tag.y - TALL / 2, now);
      tag.root.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y + tag.y).toFixed(1)}px) translate(-50%, -100%)`;
      tag.root.style.zIndex = tag.root.classList.contains("chosen") ? "2000" : String(1000 - Math.round(p.away));
    }
  }

  dispose(): void {
    for (const t of this.tags.values()) t.root.remove();
    this.far?.root.remove();
    this.tags.clear();
  }
}
