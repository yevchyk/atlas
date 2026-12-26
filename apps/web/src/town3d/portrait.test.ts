import type { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { eyeFor, portraitEye, type Sitter } from "./portrait";

const kozak: Sitter = { x: 10, y: 9, z: 20, tall: 1.7, front: 0 };
const flat = () => 9;
const away = (who: Sitter, eye: Vector3) => Math.hypot(eye.x - who.x, eye.z - who.z);

describe("where the eye stands for a portrait", () => {
  it("is right before them, about as high as the eyes of a man", () => {
    const { eye, turn } = eyeFor(kozak, () => true, flat);
    expect(turn).toBe(0);
    expect(eye.x).toBeCloseTo(10);
    expect(eye.z).toBeGreaterThan(26);
    expect(eye.y - kozak.y).toBeCloseTo(1.275);
  });

  it("comes nearer to a dog and bends down to it", () => {
    const dog = { ...kozak, tall: 0.8 };
    const { eye } = eyeFor(
      dog,
      () => true,
      () => 0,
    );
    expect(away(dog, eye)).toBeLessThan(away(kozak, eyeFor(kozak, () => true, flat).eye));
    expect(eye.y - dog.y).toBeCloseTo(0.8);
  });

  it("goes round where a wall hides them, and nearer only when no side is free", () => {
    // A long wall five metres before them, open on the left.
    const wall = (_: Vector3, to: Vector3) => to.z < 25 || to.x < 6.2;
    const beside = eyeFor(kozak, wall, flat);
    expect(beside.turn).toBeCloseTo(-0.6);
    expect(away(kozak, beside.eye)).toBeCloseTo(away(kozak, eyeFor(kozak, () => true, flat).eye));

    const yard = (_: Vector3, to: Vector3) => away(kozak, to as Vector3) < 6;
    const near = eyeFor(kozak, yard, flat);
    expect(near.turn).toBe(0);
    expect(away(kozak, near.eye)).toBeLessThan(6);
  });

  it("does not look down from a hill, and never from under the ground", () => {
    const hill = (_: number, z: number) => (z > 24 ? 14 : 9);
    expect(eyeFor(kozak, () => true, hill).eye.z).toBeLessThan(24.01);
    const bank = (_: number, z: number) => (z > 24 ? 10 : 9);
    expect(eyeFor(kozak, () => true, bank).eye.y).toBeCloseTo(10.9);
  });

  it("would rather not have a bare rock behind them", () => {
    const cliff = (_: number, z: number) => (z < 14 ? 15 : 9);
    const { turn } = eyeFor(kozak, () => true, cliff);
    expect(Math.abs(turn)).toBeGreaterThan(0.8);
    // Low and far away it hides nothing.
    const bank = (_: number, z: number) => (z < 2 ? 15 : 9);
    expect(eyeFor(kozak, () => true, bank).turn).toBe(0);
    // Rock all around: there is no better side than the first.
    const pit = (x: number, z: number) => (Math.hypot(x - 10, z - 20) > 9 ? 20 : 9);
    expect(eyeFor(kozak, () => true, pit).turn).toBe(0);
  });

  it("is found even where they are walled in", () => {
    const { eye } = eyeFor(kozak, () => false, flat);
    expect(away(kozak, eye)).toBeLessThan(4);
  });

  it("looks straight ahead and leaves the foot of the picture to words", () => {
    const { eye } = eyeFor(kozak, () => true, flat);
    const camera = portraitEye(kozak, eye, 1080, 1350);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const feet = eye.clone().set(kozak.x, kozak.y, kozak.z).project(camera);
    const head = eye
      .clone()
      .set(kozak.x, kozak.y + kozak.tall, kozak.z)
      .project(camera);
    // 1 is the top of the picture, -1 its foot.
    expect(head.y).toBeGreaterThan(0.2);
    expect(feet.y).toBeGreaterThan(-0.3);
    expect(Math.abs(head.x - feet.x)).toBeLessThan(0.01);
  });
});
