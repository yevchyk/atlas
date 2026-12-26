import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { campaignSchema } from "../content/campaign";
import { troopDwellingListSchema, troopWildsSchema } from "../content/dwellings";
import { fieldRulesSchema, type Troop, troopListSchema } from "../content/field";
import { pointRulesSchema } from "../content/points";
import {
  billOf,
  type Fighter,
  fairPrice,
  fullSquad,
  headsFor,
  type PointsBook,
  pointsOf,
  skillPercent,
} from "./points";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}.json`, import.meta.url), "utf8"));
const rules = pointRulesSchema.parse(read("points"));
const { damage, skills } = fieldRulesSchema.parse(read("field"));
const book: PointsBook = { points: rules, damage, skills };
const troops = troopListSchema.parse(read("troops"));
const byId = Object.fromEntries(troops.map((t) => [t.id, t])) as Record<string, Troop>;
const campaign = campaignSchema.parse(read("campaign"));

const plain: Fighter = { count: 40, hp: 50, power: 5, defense: 3, speed: 5, attack: "melee", traits: [] };
const price = (more: Partial<Fighter>) => pointsOf({ ...plain, ...more }, book);

describe("the price of a fighter", () => {
  it("is the measure itself for somebody plain", () => {
    expect(price({})).toBeCloseTo(rules.plain.points, -1);
  });

  it("grows with everything that makes a squad stronger", () => {
    for (const more of [{ hp: 60 }, { power: 7 }, { defense: 6 }, { speed: 8 }, { count: 50 }])
      expect(price(more), JSON.stringify(more)).toBeGreaterThan(price({}));
    for (const trait of ["flies", "regrows", "anti-large", "fear"] as const)
      expect(price({ traits: [trait] }), trait).toBeGreaterThan(price({}));
    expect(price({ skill: "shield-wall" })).toBeGreaterThan(price({}));
  });

  it("makes a point of blow dearer on whoever lives long, and a trait dearer on whoever is strong", () => {
    const more = (hp: number, power: number) => price({ hp, power: power + 2 }) - price({ hp, power });
    expect(more(100, 5)).toBeGreaterThan(more(50, 5) * 1.2);
    const wings = (hp: number) => price({ hp, traits: ["flies"] }) - price({ hp });
    expect(wings(100)).toBeGreaterThan(wings(50) * 1.2);
  });

  it("asks more for a trait against somebody from those who choose whom to hit", () => {
    const share = (attack: Fighter["attack"]) => price({ attack, traits: ["anti-large"] }) / price({ attack });
    expect(share("ranged")).toBeGreaterThan(share("melee"));
  });

  it("counts a skill by what it gives and for how much of the time", () => {
    const wedge = skills.wedge;
    if (!wedge) throw new Error("no wedge");
    expect(skillPercent(wedge, rules)).toBeGreaterThan(100);
    expect(skillPercent({ ...wedge, rest: wedge.rest * 2 }, rules)).toBeLessThan(skillPercent(wedge, rules));
    expect(skillPercent({ ...wedge, ticks: wedge.ticks * 2 }, rules)).toBeGreaterThan(skillPercent(wedge, rules));
  });

  it("tells every line of the bill, and the lines make the sum", () => {
    const { points, lines } = billOf({ ...plain, traits: ["flies"], skill: "wedge" }, book);
    expect(lines.map((l) => l.id)).toEqual(["life", "blow", "defense", "pace", "attack", "flies", "skill"]);
    expect(lines.reduce((sum, l) => (sum * l.percent) / 100, rules.plain.points)).toBeCloseTo(points, -1);
  });
});

describe("a full squad", () => {
  it("is few of the strong and many of the weak, and costs the same", () => {
    const [elite, rabble] = [
      { ...plain, hp: 130, power: 12, defense: 6 },
      { ...plain, hp: 22, power: 4, defense: 0 },
    ];
    const [few, crowd] = [fullSquad(elite, book), fullSquad(rabble, book)];
    expect(few).toBeLessThan(15);
    expect(crowd).toBeGreaterThan(60);
    expect(price({ ...elite, count: few }) / rules.full).toBeCloseTo(1, 1);
    expect(fullSquad({ ...elite, lone: true }, book)).toBe(1);
  });
});

describe("the troops of the game", () => {
  it.each(troops.map((t) => [t.id, t] as const))("%s has the price of the formula, and a fair one", (_, t) => {
    // `pnpm balance write` puts it into the content.
    expect(t.points).toBe(pointsOf(t, book));
    const fair = fairPrice(t, rules);
    expect(Math.abs(t.points - fair)).toBeLessThanOrEqual((fair * rules.spread) / 100);
  });

  it("start every nation with an equal army", () => {
    const worth = Object.values(campaign.starter).map((army) =>
      Object.entries(army).reduce((sum, [id, n]) => sum + ((byId[id]?.points ?? 0) * n) / (byId[id]?.count ?? 1), 0),
    );
    expect(Math.max(...worth) / Math.min(...worth)).toBeLessThan(1.05);
  });

  it("come from buildings as fast as they are cheap", () => {
    for (const d of troopDwellingListSchema.parse(read("dwellings"))) {
      for (const level of d.cost.keys()) {
        expect(
          d.fighters.reduce((sum, f) => sum + (f.share[level] ?? 0), 0),
          `${d.id} ${level + 1}`,
        ).toBe(100);
        for (const f of d.fighters) {
          const share = ((rules.week[level] ?? 0) * (f.share[level] ?? 0)) / 100;
          expect(f.perWeek[level], `${d.id} ${f.troop}`).toBe(
            share === 0 ? 0 : headsFor(byId[f.troop] as Troop, share),
          );
        }
      }
    }
  });

  it("join on the map in numbers of the same worth", () => {
    for (const list of Object.values(troopWildsSchema.parse(read("wilds")).byTerrain))
      for (const w of list ?? [])
        expect(w.joins, w.troop).toEqual(rules.find.map((points) => headsFor(byId[w.troop] as Troop, points)));
  });
});
