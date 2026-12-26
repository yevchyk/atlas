import type { TroopClassId } from "@atlas/shared";
import type { ReactNode } from "react";
import { signOf } from "../ui/art";

/** Line icons of the battle screen, 24×24, one stroke width. */
const paths: Record<string, ReactNode> = {
  needle: <path d="M12 3l5.5 17-5.5-4-5.5 4z" fill="currentColor" />,
  check: <path d="M4 12.5l5.2 5.5L20 6.5" />,
  undo: (
    <>
      <path d="M9 5L4 10l5 5" />
      <path d="M4 10h9a6 6 0 0 1 0 12h-3" transform="translate(0 -2)" />
    </>
  ),
  infantry: (
    <>
      <path d="M5 4c5 2 10 7 13 13" />
      <path d="M19 4C14 6 9 11 6 17" />
      <path d="M4 15l5 5M20 15l-5 5" />
    </>
  ),
  spears: (
    <>
      <path d="M12 21V8" />
      <path d="M12 2l3 6h-6z" />
      <path d="M5 10v5c0 3 3 5 7 6 4-1 7-3 7-6v-5" />
    </>
  ),
  ranged: (
    <>
      <path d="M6 3c9 2 13 9 12 18" />
      <path d="M6 3l12 18" />
      <path d="M4 20L19 6M19 6h-5M19 6v5" />
    </>
  ),
  cavalry: (
    <>
      <path d="M6 21c0-5 3-6 3-10L5 13l-2-3 6-6 1-2 2 2c5 1 8 6 8 17" />
      <path d="M10 7.5h.01" />
    </>
  ),
  flyer: (
    <>
      <path d="M12 9c-2-4-6-5-10-4 1 5 4 8 8 9l2 6 2-6c4-1 7-4 8-9-4-1-8 0-10 4z" />
    </>
  ),
  monster: (
    <>
      <path d="M4 5c1 4 2 5 4 6M20 5c-1 4-2 5-4 6" />
      <path d="M7 10c3-2 7-2 10 0l1 5c-1 4-3 6-6 6s-5-2-6-6z" />
      <path d="M9.5 14h.01M14.5 14h.01M10 18l2-1 2 1" />
    </>
  ),
  swarm: (
    <>
      <path d="M12 13c-3 0-5 2-5 4.5 0 2 2 2.5 5 2.5s5-.5 5-2.5c0-2.5-2-4.5-5-4.5z" />
      <path d="M6 9.5v1.5M10 5v2M14 5v2M18 9.5v1.5" />
    </>
  ),
  support: (
    <>
      <path d="M5 20C4 11 9 5 20 4c0 11-6 16-13 14" />
      <path d="M4 21c3-6 6-9 11-12" />
    </>
  ),
  hold: (
    <>
      <path d="M12 3l7 3v6c0 5-3 7-7 9-4-2-7-4-7-9V6z" />
    </>
  ),
  attack: (
    <>
      <path d="M20 4l-9 9M20 4h-5M20 4v5" />
      <path d="M8 12l4 4M10 14l-6 6" />
    </>
  ),
  quiet: (
    <>
      <path d="M6 3c9 2 13 9 12 18" />
      <path d="M4 4l16 16" />
    </>
  ),
  retreat: (
    <>
      <path d="M10 6l-6 6 6 6" />
      <path d="M4 12h11c3 0 5 2 5 5" />
    </>
  ),
  rally: (
    <>
      <path d="M6 21V4" />
      <path d="M6 5h11l-3 4 3 4H6" />
    </>
  ),
  group: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <path d="M16.5 14v5M14 16.5h5" />
    </>
  ),
  mana: <path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" />,
  sound: (
    <>
      <path d="M4 9.5v5h3.5L12 18V6L7.5 9.500z" />
      <path d="M15.5 9c1.3 1.8 1.3 4.2 0 6M18 6.500c2.7 3.2 2.7 7.8 0 11" />
    </>
  ),
  mute: (
    <>
      <path d="M4 9.500v5h3.500L12 18V6L7.5 9.500z" />
      <path d="M16 10l5 5M21 10l-5 5" />
    </>
  ),
  condition: (
    <>
      <path d="M6 3h12M6 21h12M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9s8 3 8 9" />
    </>
  ),
  zeal: <path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 1-2 2-5 1-8z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  play: <path d="M7 4l12 8-12 8z" />,
  bird: <path d="M2 9c5-3 8-1 10 4 2-5 5-7 10-4-4 0-7 2-8 7l-2 2-2-2C9 11 6 9 2 9z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
    </>
  ),
  moon: <path d="M19 14.5A8 8 0 0 1 9.5 5a8 8 0 1 0 9.5 9.5z" />,
  skip: <path d="M4 6l7 6-7 6zM12 6l7 6-7 6zM20.5 6v12" />,
  bell: (
    <>
      <path d="M6 17V11a6 6 0 0 1 12 0v6l2 1H4z" />
      <path d="M10 21h4" />
    </>
  ),
  "fire-rain": (
    <>
      <path d="M12 21c-4 0-6-2-6-5 0-4 4-5 4-10 4 2 8 6 8 10 0 3-2 5-6 5z" />
      <path d="M12 21c-2-1-2-4 0-6 2 2 2 5 0 6z" />
    </>
  ),
  "thorn-wall": (
    <>
      <path d="M3 18c5-1 4-10 9-10s4 9 9 10" />
      <path d="M7 13l-3-2M10 9L8 5M14 9l2-4M17 13l3-2" />
    </>
  ),
  fog: <path d="M4 8c3-3 5 2 8 0s5-2 8 0M4 13c3-3 5 2 8 0s5-2 8 0M4 18c3-3 5 2 8 0s5-2 8 0" />,
  regrowth: (
    <>
      <path d="M12 21v-9" />
      <path d="M12 13C12 8 9 6 4 6c0 5 3 7 8 7zM12 11c0-4 3-6 8-6 0 4-3 7-8 7" />
    </>
  ),
  "rally-call": (
    <>
      <path d="M4 10v4l9 4V6z" />
      <path d="M16 9c1 2 1 4 0 6M19 7c2 3 2 7 0 10" />
    </>
  ),
  "stone-skin": (
    <>
      <path d="M12 3l7 4v6l-3 6H8l-3-6V7z" />
      <path d="M5 7l7 4 7-4M12 11v8" />
    </>
  ),
  skull: (
    <>
      <path d="M5 11a7 7 0 0 1 14 0c0 3-2 4-2 6H7c0-2-2-3-2-6z" />
      <path d="M9.5 11.5h.01M14.5 11.5h.01M10 20v-3M14 20v-3" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  back: <path d="M15 5l-7 7 7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  star: <path d="M12 3l2.6 6 6.4.5-5 4 1.7 6.5L12 16.5 6.3 20 8 13.5l-5-4 6.4-.5z" />,
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M9 9h.01M15 15h.01M15 9h.01M9 15h.01" />
    </>
  ),
  download: <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />,
  upload: <path d="M12 16V5M7 9l5-5 5 5M5 20h14" />,
  map: (
    <>
      <path d="M9 4L3 6.500v13.500l6-2.5 6 2.5 6-2.500V4l-6 2.500z" />
      <path d="M9 4v13.500M15 6.500V20" />
    </>
  ),
  battles: (
    <>
      <path d="M4 4l12 12M4 4v3.500l10 10M4 4h3.500l10 10" />
      <path d="M20 4l-6.5 6.500M10.5 13.500L4.5 19.500M13 19l6-6M18 18l2.5 2.500M5 13l6 6" />
    </>
  ),
  army: (
    <>
      <path d="M12 3l7 3v5.500c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.500V6z" />
      <path d="M12 7.500v9M8.5 11h7" />
    </>
  ),
  castle: (
    <>
      <path d="M5 21V8L4 7V3.500h3V5h3V3.500h4V5h3V3.500h3V7l-1 1v13z" />
      <path d="M10 21v-5a2 2 0 0 1 4 0v5M5.5 9.500h13" />
    </>
  ),
  forge: (
    <>
      <path d="M4 11h12c0 3-2 4.5-4 5v2.500h2V21H6v-2.500h2V16c-2.5-.7-4-2.5-4-5z" />
      <path d="M13 8l4-5 3 2.500L16 9" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </>
  ),
  chest: (
    <>
      <path d="M4 11V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2M4 11h16v8H4z" />
      <path d="M10.500 11v3h3v-3" />
    </>
  ),
  scales: (
    <>
      <path d="M12 4v16M8 20h8M5 7l7-1.500L19 7" />
      <path d="M5 7l-2.500 6h5zM19 7l-2.500 6h5zM2.500 13a2.500 2.500 0 0 0 5 0M16.500 13a2.500 2.500 0 0 0 5 0" />
    </>
  ),
  house: (
    <>
      <path d="M3 12l9-8 9 8M5.500 10v10h13V10" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  walk: (
    <>
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="M12.5 8.500l-1.5 5 3 3 1 5M11 13.500L9 21M12.5 8.500L9 10.5 8 14M12.5 8.500l2 3 3 1" />
    </>
  ),
  fence: <path d="M4 20V8l2-3 2 3v12zM10 20V8l2-3 2 3v12zM16 20V8l2-3 2 3v12zM3 11h18M3 16h18" />,
  gate: (
    <>
      <path d="M4 21V5h16v16M4 9h16" />
      <path d="M7 21v-9h10v9M12 12v9M10 16h.01M14 16h.01" />
    </>
  ),
  "archer-tower": (
    <>
      <path d="M8 21l1-11h6l1 11M6 10V5h2.5v2h2V5h3v2h2V5H18v5z" />
      <path d="M12 13v3" />
    </>
  ),
  cannon: (
    <>
      <path d="M3 9l13-3 1 5-12 4a3 3 0 0 1-2-6z" />
      <circle cx="9" cy="17" r="3.5" />
      <path d="M12.5 17H20M19 6l2-1M19.5 9H22" />
    </>
  ),
  moat: <path d="M3 5l4 4v7h10V9l4-4M7 12c2-2 3 1 5 0s3-1 5 0" />,
  trap: (
    <>
      <path d="M3 14a9 6 0 0 1 18 0z" />
      <path d="M6 9l1.5 4M10 8l.5 4M14 8l-.5 4M18 9l-1.5 4M3 14v3h18v-3" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
    </>
  ),
  time: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
};

export type IconName = keyof typeof paths | TroopClassId;

/** Which of Astra's paintings stands for a sign; the line drawing serves where there is none. */
const painted: Record<string, string> = {
  power: "order-attack",
  defense: "order-hold",
  life: signOf("stat-life") ? "stat-life" : "spell-regrowth",
  speed: signOf("stat-speed") ? "stat-speed" : "role-cavalry",
  hold: "order-hold",
  attack: "order-attack",
  quiet: "order-quiet",
  condition: "time",
  retreat: "order-retreat",
  rally: "order-rally",
  zeal: "order-zeal",
  group: "order-group",
  "fire-rain": "spell-fire-rain",
  "thorn-wall": "spell-thorn-wall",
  fog: "spell-fog",
  regrowth: "spell-regrowth",
  "rally-call": "spell-rally-call",
  "stone-skin": "spell-stone-skin",
  infantry: "role-infantry",
  spears: "role-spears",
  ranged: "role-ranged",
  cavalry: "role-cavalry",
  flyer: "role-flyer",
  monster: "role-monster",
  swarm: "role-swarm",
  support: "role-support",
  artillery: "fort-cannon",
  fence: "fort-fence",
  gate: "fort-gate",
  "archer-tower": "fort-tower",
  cannon: "fort-cannon",
  moat: "fort-moat",
  trap: "fort-trap",
  swords: "nav-battles",
};
const alike = [
  ...["time", "skull", "star", "close", "back", "sound", "mute", "menu", "lock", "point"],
  ...["mace", "pause", "play", "skip", "sun", "moon", "bird", "house", "chest", "walk", "book", "shovel"],
  ...["hammer", "ledger", "gift", "stake-even", "stake-hard", "stake-grim"],
  ...["gear", "bandage", "rise", "tick", "flag", "next", "tent", "letter"],
  ...["horde-wolves", "horde-witches", "horde-breakers", "horde-flood"],
];

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const url = signOf(painted[name] ?? (alike.includes(name) ? name : ""));
  // A painting needs more room than a line to be read.
  const wide = Math.round(size * 1.35);
  // The size goes into the style: lists style their portraits by the tag, a sign among them keeps its own.
  if (url) return <img className="ui-sign" src={url} style={{ width: wide, height: wide }} alt="" draggable={false} />;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? null}
    </svg>
  );
}
