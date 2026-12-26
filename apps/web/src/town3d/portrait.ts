import { PerspectiveCamera, Vector3 } from "three";

/** Somebody or something a picture is taken of. */
export interface Sitter {
  /** The ground under them. */
  x: number;
  y: number;
  z: number;
  /** Metres from there to the top. */
  tall: number;
  /** The side they should be seen from: a turn round the upright. */
  front: number;
  /** What must be seen stands so far before the middle: a house has its door there. */
  before?: number;
}

/** What has to be seen of them, parts of their height: up, and to the side. A post before one half of a man is in the way too. */
const marks = [
  [0.6, 0],
  [0.88, 0],
  [0.35, 0],
  [0.72, 0.25],
  [0.72, -0.25],
  [0.68, 0.18],
  [0.68, -0.18],
  [0.64, 0.12],
  [0.64, -0.12],
  [0.56, 0.06],
  [0.56, -0.06],
] as const;

/** The eye would like to stand right in front; where something hides them it goes round, and nearer where it is crowded. */
const rounds = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.3, -1.3, 1.8, -1.8, 2.4, -2.4, Math.PI];
const nearer = [1, 0.8, 0.6];
/** It stands on the ground as well, but nobody wants to be looked down at from a hill, metres. */
const soles = 0.9;
const slope = 1.5;
/** A bare rock behind them may rise so high in the picture, metres for every metre away: something has to be seen over it. */
const rock = 0.24;
const farthest = 60;

/** How high the eye is over the ground of the one who is drawn: about the eyes of a grown man, a dog is met lower. */
const levelOf = (tall: number) => Math.min(3, Math.max(0.8, tall * 0.75));

/**
 * Where the eye stands for a portrait, and the turn round the upright it looks from. `open` says whether nothing
 * stands between two places. A side with nothing but a rock behind them is taken when there is no other.
 */
export function eyeFor(
  who: Sitter,
  open: (from: Vector3, to: Vector3) => boolean,
  heightAt: (x: number, z: number) => number,
): { eye: Vector3; turn: number } {
  const far = (who.before ?? 0) + 2.4 + 2.7 * who.tall;
  const stand = (turn: number, away: number) =>
    new Vector3(who.x + Math.sin(turn) * away, who.y + levelOf(who.tall), who.z + Math.cos(turn) * away);
  const walled = (turn: number, eye: Vector3) => {
    const [dx, dz] = [Math.sin(turn), Math.cos(turn)];
    for (let d = 2; d < farthest; d += 2) {
      if (heightAt(who.x - dx * d, who.z - dz * d) - eye.y > rock * (Math.hypot(eye.x - who.x, eye.z - who.z) + d))
        return true;
    }
    return false;
  };
  let dull: { eye: Vector3; turn: number } | null = null;
  for (const near of nearer) {
    for (const round of rounds) {
      const turn = who.front + round;
      const eye = stand(turn, far * near);
      const ground = heightAt(eye.x, eye.z) + soles;
      if (ground > eye.y + slope) continue;
      eye.y = Math.max(eye.y, ground);
      const seen = marks.every(([up, side]) => {
        const mark = stand(turn, who.before ?? 0);
        mark.x += Math.cos(turn) * who.tall * side;
        mark.y = who.y + who.tall * up;
        mark.z -= Math.sin(turn) * who.tall * side;
        return open(mark, eye);
      });
      if (!seen) continue;
      if (!walled(turn, eye)) return { eye, turn };
      dull ??= { eye, turn };
    }
  }
  if (dull) return dull;
  // Walled in on all sides: nobody stands so near to them that something could be between.
  return { eye: stand(who.front, far * 0.4), turn: who.front };
}

/** The eye itself: it looks straight ahead, so walls stand upright; the foot of the picture is left to words. */
export function portraitEye(who: Sitter, at: Vector3, width: number, height: number): PerspectiveCamera {
  const eye = new PerspectiveCamera(48, width / height, 0.2, 2000);
  eye.position.copy(at);
  eye.lookAt(who.x, who.y + levelOf(who.tall), who.z);
  eye.setViewOffset(width, height, 0, 0.1 * height, width, height);
  return eye;
}
