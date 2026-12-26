import { describe, expect, it } from "vitest";
import { flagFor, type Grounds, type Guest, groupEye, most, placeOf, rowsOf, settingFor, sharesOf } from "./group";

const man: Guest = { wide: 0.34, tall: 1.8, leads: false };
const hero: Guest = { ...man, leads: true };
const dog: Guest = { wide: 0.4, tall: 1.1, leads: false };
const rider: Guest = { wide: 0.9, tall: 2.9, leads: false };
const boar: Guest = { wide: 1.1, tall: 2.5, leads: false };
const crow: Guest = { wide: 0.5, tall: 0.45, leads: false, flies: true };
const sun = { x: -0.62, y: 0.72, z: -0.34 };

describe("who comes to the photograph", () => {
  it("everybody of a small army, and somebody of every squad of a large one", () => {
    expect(sharesOf([3, 2, 1])).toEqual([3, 2, 1]);
    const shares = sharesOf([50, 40, 1, 0, 30]);
    expect(shares.reduce((a, n) => a + n)).toBe(most);
    expect(shares[2]).toBe(1);
    expect(shares[3]).toBe(0);
    expect(shares[0]).toBeGreaterThan(shares[4] as number);
  });

  it("the leader in the middle of the front row, dogs in front, riders behind", () => {
    const guests = [...Array.from({ length: 12 }, () => man), rider, hero, dog, rider, dog];
    const stands = rowsOf(guests);
    const of = (g: Guest) => stands.filter((_, i) => guests[i] === g);
    const [leader] = of(hero);
    expect(Math.abs(leader?.side ?? 9)).toBeLessThan(0.7);
    expect(leader?.back).toBe(Math.min(...stands.map((s) => s.back)));
    const last = Math.max(...of(man).map((s) => s.back));
    for (const s of of(dog)) expect(s.back).toBeLessThan(1);
    for (const s of of(rider)) expect(s.back).toBeGreaterThanOrEqual(last);
  });

  it("nobody before the face of a beast, nobody behind the leader's back", () => {
    const guests = [hero, ...Array.from({ length: 18 }, () => man), boar, boar];
    const stands = rowsOf(guests);
    // Where somebody is seen from the eye nine metres before the front row.
    const seen = stands.map((s) => s.side / (9 + s.back));
    const people = seen.slice(1, 19);
    for (const beast of seen.slice(19)) for (const one of people) expect(Math.abs(one - beast)).toBeGreaterThan(0.03);
    expect(Math.sign(seen[19] as number)).toBe(-Math.sign(seen[20] as number));
    for (const one of people) expect(Math.abs(one)).toBeGreaterThan(0.03);
  });

  it("the flag on the side where no beast is", () => {
    const at = (guests: Guest[]) => flagFor(guests, rowsOf(guests)).side;
    const men = Array.from({ length: 6 }, () => man);
    expect(at([hero, ...men])).toBeGreaterThan(1);
    expect(at([hero, ...men, boar])).toBeLessThan(-1);
    expect(Math.abs(at([hero, ...men, boar, boar]))).toBeLessThan(1);
  });

  it("birds over the heads, and nobody has to make room for them", () => {
    const [flock, plain] = [rowsOf([man, crow, hero, crow, man]), rowsOf([man, hero, man])];
    expect(flock[1]?.up).toBeGreaterThan(2.4);
    expect(flock[3]?.up).toBeGreaterThan(2.4);
    expect([flock[0], flock[2], flock[4]]).toEqual(plain);
  });

  it("nobody stands on the feet of another", () => {
    const guests = [hero, ...Array.from({ length: 20 }, () => man), rider, rider, rider];
    const stands = rowsOf(guests);
    stands.forEach((a, i) => {
      stands.slice(i + 1).forEach((b, j) => {
        const least = ((guests[i] as Guest).wide + (guests[i + 1 + j] as Guest).wide) * 0.95;
        expect(Math.hypot(a.side - b.side, a.back - b.back)).toBeGreaterThan(least);
      });
    });
  });
});

/** A long street from the west to the east, twenty metres wide between houses of twelve, with a tower at its east end. */
const street: Grounds = {
  half: 160,
  free: (_, z) => Math.abs(z) < 10,
  tall: (x, z) => (Math.abs(z) < 10 ? (x > 150 ? 36 : 0) : 12),
  proud: (x, z) => x > 150 && Math.abs(z) < 10,
};

describe("where it is taken", () => {
  it("looks along a street to the tower, not at the wall across it", () => {
    const at = settingFor(street, { x: 0, z: 0 }, sun);
    expect(at).not.toBeNull();
    // The eye stands to the west of the group and looks to the east.
    expect(Math.sin(at?.turn ?? 0)).toBeLessThan(-0.9);
  });

  it("keeps out of the shadow of a tall house", () => {
    // A square with a hall on its sunny side: nobody has to stand right behind it.
    const square: Grounds = {
      half: 160,
      free: (x, z) => Math.hypot(x, z) < 60 && !(x < -20 && z < -20),
      tall: (x, z) => (x < -20 && x > -40 && z < -20 && z > -40 ? 30 : Math.hypot(x, z) > 62 ? 12 : 0),
      proud: () => false,
    };
    const dark = (x: number, z: number) =>
      [...Array(70).keys()].some((d) => square.tall(x + sun.x * d, z + sun.z * d) > sun.y * d + 1.8);
    expect(dark(-12, -12)).toBe(true);
    const at = settingFor(square, { x: -12, z: -12 }, sun);
    expect(at && dark(at.x, at.z)).toBe(false);
  });

  it("finds no place where there is no room", () => {
    expect(settingFor({ ...street, free: (_, z) => Math.abs(z) < 2 }, { x: 0, z: 0 }, sun)).toBeNull();
  });

  it("has everybody in the picture, over the words", () => {
    const at = { x: 12, z: -30, turn: 2.1, worth: 1 };
    const eye = groupEye(at, 1080, 1350);
    eye.updateProjectionMatrix();
    const guests = [hero, ...Array.from({ length: 23 }, () => man)];
    for (const stand of rowsOf(guests)) {
      const { x, z } = placeOf(at, stand);
      for (const y of [0, 1.8]) {
        const p = eye.position.clone().set(x, y, z).project(eye);
        expect(Math.abs(p.x)).toBeLessThan(0.98);
        expect(p.y).toBeGreaterThan(-0.3);
        expect(p.y).toBeLessThan(0.5);
      }
    }
  });
});
