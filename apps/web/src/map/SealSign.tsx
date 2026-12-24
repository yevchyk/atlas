/** What is pressed into the wax of a stamp, 24×24, by the kind of the sight. */
export const sealPaths: Record<string, string> = {
  theatre:
    "M4 5c2 1 5 1 8 0v7a4 5 0 0 1-8 0zM13 10c2 1 4 1 7 0v6a3.500 4.500 0 0 1-7 1M6.500 9h.1M9.500 9h.1M6.500 12.500c1 1 2 1 3 0",
  museum: "M4 9l8-5 8 5zM6 10v7M10 10v7M14 10v7M18 10v7M4 19h16",
  monument: "M9 20h6M10 17h4M11 17l.5-8h1l.5 8M12 3.500a2 2 0 1 0 .01 0M7 20h10",
  castle: "M5 20V7h3v3h2V7h4v3h2V7h3v13zM10 20v-4a2 2 0 0 1 4 0v4",
  art: "M12 4a8 8 0 1 0 0 16c2 0 2-2 1-3s0-3 2-3h2c2 0 3-1 3-3 0-4-4-7-8-7zM8 9h.1M12 7.500h.1M16 9h.1M7.500 13h.1",
  sight: "M12 3.500l2.500 5.500 6 .6-4.500 4 1.300 5.900L12 16.500 6.700 19.500 8 13.600l-4.500-4 6-.6z",
};

/** The uneven edge of pressed wax around (0, 0). */
const wax = (r: number): string => {
  const points = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    const at = r * (1 + 0.045 * Math.sin(i * 2.1) + 0.03 * Math.cos(i * 3.7));
    return `${(Math.cos(a) * at).toFixed(2)} ${(Math.sin(a) * at).toFixed(2)}`;
  });
  return `M${points.join("L")}Z`;
};

const colors = {
  own: { edge: "#6d1d17", face: "#a5352a", cut: "#ffd9b8" },
  wait: { edge: "#4a443c", face: "#7d7468", cut: "#efe4cf" },
} as const;

/** A seal: red once it is in the diary, grey while the sight waits. */
export function SealSign({ kind, own = true, size = 64 }: { kind: string; own?: boolean; size?: number }) {
  const c = own ? colors.own : colors.wait;
  return (
    <svg width={size} height={size} viewBox="-32 -32 64 64" aria-hidden="true">
      <path d={wax(28)} fill={c.edge} />
      <path d={wax(26)} fill={c.face} transform="translate(-0.8 -1.2)" />
      <circle r="19" fill="none" stroke={c.edge} strokeWidth="1.500" opacity="0.7" />
      <path
        d={sealPaths[kind] ?? sealPaths.sight}
        transform="translate(-15 -15) scale(1.25)"
        fill="none"
        stroke={c.cut}
        strokeWidth="1.700"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const SIDE = 116;

/** The same for the map: "theatre|own". */
export async function sealOf(name: string): Promise<ImageData | null> {
  const [kind = "", own = ""] = name.split("|");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const c = own ? colors.own : colors.wait;
  g.translate(SIDE / 2, SIDE / 2);
  g.scale(1.7, 1.7);
  g.shadowColor = "rgb(0 0 0 / 55%)";
  g.shadowBlur = 8;
  g.shadowOffsetY = 4;
  g.fillStyle = c.edge;
  g.fill(new Path2D(wax(28)));
  g.shadowColor = "transparent";
  g.translate(-0.8, -1.2);
  g.fillStyle = c.face;
  g.fill(new Path2D(wax(26)));
  g.translate(-14.2, -13.8);
  g.scale(1.25, 1.25);
  g.strokeStyle = c.cut;
  g.lineWidth = 1.8;
  g.lineCap = g.lineJoin = "round";
  g.stroke(new Path2D(sealPaths[kind] ?? sealPaths.sight));
  return g.getImageData(0, 0, SIDE, SIDE);
}
