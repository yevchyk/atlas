import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  type Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import type { Vec } from "../battle3d/shape";

/** Where a word may stand on a thing of the green: a board on one of its limbs, seen from both sides. */
export interface Board {
  limb: number;
  /** The middle of the board, in metres of the limb. */
  at: Vec;
  wide: number;
  high: number;
  /** Half of its thickness. */
  half: number;
}

/** Dots of one line on the sheet. */
const [long, tall] = [512, 96];
/** The longest name a board can bear. */
const most = 24;

/** As much of a name as a board can bear: whole words, and dots for the rest. */
export function short(name: string): string {
  if (name.length <= most) return name;
  const cut = name.slice(0, most - 1);
  const gap = cut.lastIndexOf(" ");
  return `${(gap > most / 2 ? cut.slice(0, gap) : cut).replace(/[\s,.«"(-]+$/, "")}…`;
}

/** Words written with a brush, one for a board. They are drawn over the boards and go with them. */
export class Writing {
  private readonly sheet: CanvasTexture;
  private readonly ink: MeshStandardMaterial;
  private readonly meshes: Mesh[] = [];

  constructor(words: readonly string[], boards: readonly Board[], limbs: readonly Group[]) {
    const page = document.createElement("canvas");
    [page.width, page.height] = [long, tall * boards.length];
    const brush = page.getContext("2d");
    if (brush) {
      brush.fillStyle = "#24170d";
      brush.textAlign = "center";
      brush.textBaseline = "middle";
      for (const [i, word] of words.slice(0, boards.length).entries()) {
        const text = short(word);
        let size = 62;
        do {
          size -= 2;
          brush.font = `800 ${size}px Bitter, Georgia, serif`;
        } while (size > 30 && brush.measureText(text).width > long - 20);
        brush.fillText(text, long / 2, tall * (i + 0.52), long - 12);
      }
    }
    this.sheet = new CanvasTexture(page);
    this.sheet.colorSpace = SRGBColorSpace;
    this.sheet.anisotropy = 4;
    this.ink = new MeshStandardMaterial({ map: this.sheet, transparent: true, depthWrite: false, roughness: 0.95 });
    for (const [i, { limb, at, wide, high, half }] of boards.entries()) {
      const group = limbs[limb];
      if (!group || !words[i]) continue;
      const [x, y, z] = at;
      const [a, b, up, down, off] = [x - wide / 2, x + wide / 2, y + high / 2, y - high / 2, half + 0.006];
      const [v0, v1] = [1 - (i + 1) / boards.length, 1 - i / boards.length];
      const paper = new BufferGeometry();
      const corners = [
        [a, down, z + off, b, down, z + off, b, up, z + off, a, up, z + off],
        [b, down, z - off, a, down, z - off, a, up, z - off, b, up, z - off],
      ].flat();
      paper.setAttribute("position", new Float32BufferAttribute(corners, 3));
      paper.setAttribute(
        "normal",
        new Float32BufferAttribute(
          [1, -1].flatMap((n) => [0, 0, n, 0, 0, n, 0, 0, n, 0, 0, n]),
          3,
        ),
      );
      const line = [0, v0, 1, v0, 1, v1, 0, v1];
      paper.setAttribute("uv", new Float32BufferAttribute([...line, ...line], 2));
      paper.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
      const mesh = new Mesh(paper, this.ink);
      mesh.renderOrder = 1;
      group.add(mesh);
      this.meshes.push(mesh);
    }
  }

  /** On a postcard nobody reads where its owner walks. */
  show(on: boolean): void {
    for (const mesh of this.meshes) mesh.visible = on;
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    this.sheet.dispose();
    this.ink.dispose();
  }
}
