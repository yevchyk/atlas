import { describe, expect, it } from "vitest";
import { before, company, edgeOf, frameAll, frameOf, holds, type Lens } from "./frame";

const phone: Lens = { turn: 0, tall: (46 * Math.PI) / 180, aspect: 390 / 844, free: 0.5 };
const seen = (lens: Lens, far: number) => {
  const high = 2 * Math.tan(lens.tall / 2) * far;
  return { along: high * lens.free, across: high * lens.aspect };
};

describe("frameOf", () => {
  it("shows a lone squad close", () => {
    expect(frameOf({ x: 5, z: 7 }, null, phone)).toEqual({ x: 5, z: 7, far: 74 });
  });

  it("holds both the squad and the enemy in front of it", () => {
    const eye = frameOf({ x: 0, z: 0 }, { x: 0, z: -24 }, phone);
    expect(eye.x).toBe(0);
    expect(eye.z).toBeCloseTo(-12);
    expect(seen(phone, eye.far).along).toBeGreaterThan(24);
  });

  it("goes higher for an enemy at the side of a narrow screen", () => {
    const front = frameOf({ x: 0, z: 0 }, { x: 0, z: -20 }, phone);
    const side = frameOf({ x: 0, z: 0 }, { x: 20, z: 0 }, phone);
    expect(side.far).toBeGreaterThan(front.far);
    // The same enemy is in front again once the camera has turned to them.
    expect(frameOf({ x: 0, z: 0 }, { x: 20, z: 0 }, { ...phone, turn: Math.PI / 2 }).far).toBeCloseTo(front.far);
  });

  it("never loses the own squad for an enemy far away", () => {
    const eye = frameOf({ x: 0, z: 0 }, { x: 0, z: -400 }, phone);
    expect(eye.far).toBeLessThan(180);
    expect(Math.abs(eye.z)).toBeLessThan(seen(phone, eye.far).along / 2);
  });
});

describe("holds", () => {
  it("rests while everybody is well inside the picture", () => {
    const eye = frameOf({ x: 0, z: 0 }, { x: 0, z: -24 }, phone);
    expect(
      holds(
        eye,
        eye.far,
        [
          { x: 0, z: 0 },
          { x: 0, z: -24 },
        ],
        phone,
      ),
    ).toBe(true);
    expect(
      holds(
        eye,
        eye.far,
        [
          { x: 0, z: -24 },
          { x: 40, z: 0 },
        ],
        phone,
      ),
    ).toBe(false);
    // From further away the same squads are inside again.
    expect(
      holds(
        eye,
        eye.far * 4,
        [
          { x: 0, z: -24 },
          { x: 40, z: 0 },
        ],
        phone,
      ),
    ).toBe(true);
  });
});

describe("edgeOf", () => {
  const box = { left: 0, right: 300, top: 100, bottom: 500 };
  const here = { x: 10, z: 10 };

  it("points up at what is ahead and to the side at what is there", () => {
    expect(edgeOf(here, { x: 10, z: -90 }, 0, box)).toMatchObject({ x: 150, y: 100 });
    expect(edgeOf(here, { x: 200, z: 10 }, 0, box)).toEqual({ x: 300, y: 300, angle: 0 });
  });

  it("turns with the camera", () => {
    const sign = edgeOf(here, { x: 200, z: 10 }, -Math.PI / 2, box);
    expect(sign.x).toBeCloseTo(150);
    expect(sign.y).toBeCloseTo(100);
  });
});

describe("frameAll", () => {
  const [own, foe] = [
    { x: 0, z: 40 },
    { x: 0, z: -40 },
  ];

  it("leaves room for the flag over whoever stands furthest", () => {
    const [plain, flags] = [frameAll([own, foe], phone, 900), frameAll([own, foe], { ...phone, flag: 0.08 }, 900)];
    expect(flags.far).toBeGreaterThan(plain.far);
    // The eye goes further up the screen, and those near by are still in the picture.
    expect(flags.z).toBeLessThan(plain.z);
    expect(own.z - flags.z).toBeLessThan((seen(phone, flags.far).along * 1.12) / 2);
  });
});

describe("company", () => {
  it("takes along as many of the army as one picture holds", () => {
    const pair = [
      { x: 0, z: 0 },
      { x: 0, z: -20 },
    ];
    const [near, far, back] = [
      { x: 14, z: 6 },
      { x: 120, z: 0 },
      { x: -8, z: 12 },
    ];
    // Whoever is too far away does not keep out those who come after.
    expect(company(pair, [near, far, back], phone, 130)).toEqual([...pair, near, back]);
    expect(frameAll(company(pair, [near, far, back], phone, 130), phone, 130).far).toBeLessThanOrEqual(130);
    expect(company(pair, [near], phone, 40)).toEqual(pair);
  });
});

describe("before", () => {
  const line = [
    { x: -12, z: 100 },
    { x: 12, z: 100 },
  ];

  it("keeps the whole own line in the picture and looks towards the enemy", () => {
    const eye = before(line, [{ x: 0, z: -200 }], phone, 130);
    expect(eye.z).toBeLessThan(100);
    expect(100 - eye.z).toBeLessThan((seen(phone, eye.far).along * 1.12) / 2);
    expect(Math.abs(eye.x)).toBeLessThan(1);
  });

  it("follows the way the eye is turned", () => {
    const eye = before(line, [{ x: 300, z: 100 }], { ...phone, turn: -Math.PI / 2 }, 130);
    expect(eye.x).toBeGreaterThan(0);
    expect(eye.z).toBeCloseTo(100);
  });

  it("only gathers the line when nobody is there to fight", () => {
    expect(before(line, [], phone, 130)).toMatchObject({ x: 0, z: 100 });
  });
});
