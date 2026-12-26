import type { FieldStructure, FieldView, Squad } from "@atlas/battle/field";
import type { FieldRules } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { fortDid, leftToBreak, whyLost, whyWon } from "./why";

const formats = { quick: { maxTicks: 240 } } as FieldRules["formats"];
const rules = { defeatPercent: 30, formats };
const squad = (name: string, more: Partial<Squad> = {}) =>
  ({ id: name, name, side: "attacker", status: "line", hp: 50, maxHp: 100, kills: 3, ...more }) as Squad;
const field = (squads: Squad[], points = 0, tick = 240) =>
  ({
    squads,
    tick,
    format: "quick",
    sides: { attacker: { squads: squads.length, points, cap: 10 }, defender: { squads: 0, points: 0, cap: 10 } },
  }) as unknown as FieldView;

describe("leftToBreak", () => {
  it("counts the squads that may still go before the army leaves", () => {
    const seven = ["a", "b", "c", "d", "e", "f", "g"].map((id) => squad(id));
    expect(leftToBreak(field(seven), "attacker", rules)).toBe(5);
    const three = seven.map((s, i) => (i < 4 ? { ...s, status: "gone" as const } : s));
    expect(leftToBreak(field(three), "attacker", rules)).toBe(1);
    expect(leftToBreak(field(three.map((s) => ({ ...s, status: "dead" as const }))), "attacker", rules)).toBe(0);
  });
});

describe("whyLost", () => {
  const gone = (name: string) => squad(name, { status: "gone" });

  it("names the squads that never fought", () => {
    const [what, next] = whyLost(
      field([gone("Козаки"), gone("Стрільці"), squad("Вершники", { hp: 100, kills: 0 })]),
      "attacker",
      { ...rules, defeatPercent: 34 },
    );
    expect(what).toContain("лишилось 1 з 3");
    expect(next).toContain("Не дійшли до бою: Вершники");
  });

  it("speaks of fear when squads ran, of orders when they were left, of tactics otherwise", () => {
    expect(whyLost(field([gone("А"), gone("Б"), gone("В")]), "attacker", rules)[1]).toContain("3 загони утекли");
    expect(whyLost(field([gone("А"), gone("Б"), gone("В")]), "attacker", rules)[1]).toContain("З героєм їх можна");
    const led = squad("Г", { status: "gone", hero: { name: "Лис" } as Squad["hero"] });
    expect(whyLost(field([gone("А"), gone("Б"), led]), "attacker", rules)[1]).toContain("збирай героєм");
    const dead = ["А", "Б", "В"].map((id) => squad(id, { status: "dead", hp: 0 }));
    expect(whyLost(field(dead, 9), "attacker", rules)[1]).toContain("майже без наказів");
    expect(whyLost(field(dead), "attacker", rules)[1]).toContain("разом");
  });

  it("says that the time was over when the army still stood", () => {
    expect(whyLost(field([squad("А"), squad("Б")]), "attacker", rules)[0]).toContain("Час вийшов");
  });

  it("tells the owner of a castle about walls, not about orders they could not give", () => {
    const lost = field([gone("А"), gone("Б")]);
    const walls = [{ side: "attacker", kind: "fence" }] as FieldStructure[];
    expect(whyLost({ ...lost, structures: [] }, "attacker", rules, true)[1]).toContain("Паркан");
    expect(whyLost({ ...lost, structures: walls }, "attacker", rules, true)[1]).toContain("вежі");
  });

  it("does not teach a player who has led the army away", () => {
    expect(whyLost(field([squad("А"), squad("Б")], 0, 30), "attacker", rules)[1]).toBeNull();
  });
});

describe("whyWon", () => {
  const foe = (name: string, status: Squad["status"]) => squad(name, { side: "defender", status });

  it("tells how the enemy went and who did the most", () => {
    const own = [squad("Козаки", { kills: 30 }), squad("Стрільці", { kills: 12 })];
    const ran = field([...own, foe("Вовки", "gone"), foe("Круки", "fleeing"), foe("Упирі", "dead")], 0, 90);
    expect(whyWon(ran, "attacker", rules)).toBe("Ворог зламався: утекли 2 загони. Відзнака бою: Козаки.");
    const fell = field([...own, foe("Вовки", "dead"), foe("Круки", "dead")], 0, 90);
    expect(whyWon(fell, "attacker", rules)).toContain("поліг до останнього загону");
    const broke = field([...own, foe("Вовки", "dead"), foe("Круки", "dead"), foe("Упирі", "line")], 0, 90);
    expect(whyWon(broke, "attacker", rules)).toContain("розбито 2 загони, решта відступила");
  });
});

describe("fortDid", () => {
  const piece = (kind: FieldStructure["kind"], work?: number, side: FieldStructure["side"] = "defender") =>
    ({ kind, side, ...(work === undefined ? {} : { work }) }) as FieldStructure;

  it("tells what each kind has done, and which stood idle", () => {
    const structures = [
      piece("fence", 10),
      piece("gate", 14),
      piece("archer-tower", 1240),
      piece("archer-tower", 60),
      piece("moat"),
      piece("trap", 900),
      piece("cannon", 5000, "attacker"),
    ];
    expect(fortDid({ structures }, "defender", 2)).toEqual([
      ["Стіни", "стримували 0:48"],
      ["Вежі", "вбили 13"],
      ["Рів", null],
      ["Пастки", "забрали 9"],
    ]);
  });

  it("is silent where there are no walls", () => {
    expect(fortDid({ structures: [] }, "attacker", 2)).toEqual([]);
  });
});
