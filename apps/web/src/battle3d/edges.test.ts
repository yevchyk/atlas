import { describe, expect, it } from "vitest";
import { roster, rules } from "./data";
import { edgesOf } from "./edges";
import { signOfSkill, skillText } from "./skills";

const { troops } = roster([], []);
const edges = (id: string) => edgesOf(troops[id] as (typeof troops)[string]);

describe("what a card says", () => {
  it("tells whom they beat and whom they fear", () => {
    expect(edges("druzhynnyk").good).toContain("кінноти й велетнів");
    expect(edges("vytiaz").bad).toContain("списів");
    expect(edges("harmata").bad[0]).toBe("усіх, хто підійшов упритул");
    expect(edges("zmii").bad).toContain("стрільців, що б'ють летючих");
  });

  it("finds something to say about everybody, and never too much", () => {
    for (const id of Object.keys(troops)) {
      const { good, bad } = edges(id);
      expect(good.length + bad.length, id).toBeGreaterThan(0);
      expect(good.length + bad.length, id).toBeLessThanOrEqual(5);
    }
  });

  it("shows every skill with a sign and with its time in words", () => {
    for (const skill of Object.values(rules.skills)) {
      expect(signOfSkill(skill)).toBeTruthy();
      expect(skillText(skill, rules)).not.toContain("{t}");
    }
  });
});
