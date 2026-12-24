import type { ReactNode } from "react";

/** Old things from chests, 64×64, with a light and a dark side like the drawings of resources. By id of a find. */
const drawings: Record<string, ReactNode> = {
  pipe: (
    <>
      <path d="M8 45l26-9 3 7-26 9c-4 1-7-5-3-7z" fill="#8a4f2c" />
      <path d="M8 45l26-9 1 3-27 9c-1-1-1-2 0-3z" fill="#c07a48" />
      <path d="M33 15h21l-3 24c-1 7-6 11-12 10-5-1-7-5-6-10z" fill="#a35c33" />
      <path d="M33 15h8l1 33c-6 1-10-4-9-9z" fill="#d18e59" />
      <ellipse cx="43.500" cy="15" rx="10.500" ry="4" fill="#4a2817" />
      <path d="M35 24c5 2 12 2 17 0" stroke="#6d3a1f" strokeWidth="2" fill="none" />
    </>
  ),
  "powder-horn": (
    <>
      <path d="M12 12c2 20 12 34 36 40l6-10C38 38 28 28 26 10z" fill="#c9a876" />
      <path d="M12 12c2 20 12 34 36 40l2-3C30 43 20 30 18 11z" fill="#8d6a3f" />
      <path d="M10 9l17-3 1 7-16 3z" fill="#d79a3d" />
      <path d="M46 53l9-13 4 4-8 12z" fill="#d79a3d" />
      <path d="M21 28c4-1 7-2 10-4M29 39c3-2 6-4 8-7" stroke="#6b4c28" strokeWidth="2" fill="none" />
    </>
  ),
  button: (
    <>
      <circle cx="33" cy="34" r="21" fill="#7c4a22" />
      <circle cx="31" cy="31" r="21" fill="#c98544" />
      <circle cx="31" cy="31" r="15" fill="#e2a863" />
      <path d="M31 18l3.500 9.500L44 31l-9.500 3.500L31 44l-3.500-9.500L18 31l9.500-3.500z" fill="#a4632d" />
      <path d="M15 25c3-7 9-11 16-11" stroke="#f7d6a2" strokeWidth="2.500" fill="none" />
    </>
  ),
  signet: (
    <>
      <path d="M32 26a17 17 0 1 1-.1 0zm0 7a10.500 10.500 0 1 0 .1 0z" fill="#d9a03a" fillRule="evenodd" />
      <path d="M21 31a17 17 0 0 0 0 23l5-4a10.500 10.500 0 0 1 0-15z" fill="#f3cd72" />
      <path d="M17 10h30l5 10-9 12H21l-9-12z" fill="#b77a22" />
      <path d="M19 12h26l4 8-8 9H23l-8-9z" fill="#8e2f24" />
      <path d="M22 26c8-1 14-5 19-12M36 21l5 5" stroke="#f4cf86" strokeWidth="2.500" fill="none" />
    </>
  ),
  tile: (
    <>
      <path d="M9 12l45-3 2 45-45 2z" fill="#6f8a5a" />
      <path d="M9 12l42-3 2 42-42 2z" fill="#efe4c8" />
      <path d="M13 16l34-2 2 34-34 2z" fill="none" stroke="#4f7a4c" strokeWidth="2.500" />
      <path d="M20 41c-1-9 4-13 10-13 1-6 3-9 7-9l5 4-4 2c1 11-4 17-11 17z" fill="#b5562c" />
      <path d="M20 41c-5-3-6-9-3-14 2 4 5 6 8 6z" fill="#3f6b45" />
      <path d="M35 19c0-3 2-4 3-3 1-2 4-1 3 2z" fill="#c9392b" />
      <path d="M27 42v5M31 41v5" stroke="#7a4a25" strokeWidth="2" />
    </>
  ),
  whistle: (
    <>
      <path d="M10 33c5-12 18-15 29-9l8-9 8 6-6 11c0 14-10 21-22 20-10-1-16-8-17-19z" fill="#b8663a" />
      <path d="M10 33c5-12 18-15 29-9l8-9 3 2-9 13c-10-6-22-5-31 3z" fill="#e0986a" />
      <circle cx="47" cy="22" r="2" fill="#3a1d10" />
      <circle cx="25" cy="39" r="3" fill="#4d2614" />
      <circle cx="35" cy="42" r="3" fill="#4d2614" />
      <path d="M18 50l-4 6h9l2-4M34 52l1 5h8l-3-8" fill="#8a4524" />
      <path d="M10 33l-5-6 8 1z" fill="#8a4524" />
    </>
  ),
  spoon: (
    <>
      <path d="M31 31l22 21c3 3-1 7-4 4L27 35z" fill="#a9743f" />
      <path d="M31 31l22 21-2 1L29 33z" fill="#dcae72" />
      <path d="M10 10c8-5 20-2 24 8 3 8-1 17-9 18-10 1-20-8-20-18 0-4 2-6 5-8z" fill="#b98148" />
      <path d="M13 13c7-3 15 0 18 7 2 6-1 12-6 13-8 1-16-6-16-13 0-3 1-5 4-7z" fill="#7d5128" />
      <path d="M10 10c3-2 7-3 11-2l-3 6-5-1-3 5-4-3c1-2 2-4 4-5z" fill="#e6c08a" />
    </>
  ),
  ducat: (
    <>
      <path d="M32 22L12 8l-2 14 14 6zM32 22L52 8l2 14-14 6z" fill="#a62c26" />
      <path d="M32 22L12 8l4 13zM32 22L52 8l-4 13z" fill="#d4513f" />
      <circle cx="32" cy="41" r="18" fill="#a8701d" />
      <circle cx="31" cy="40" r="17" fill="#eec15a" />
      <circle cx="31" cy="40" r="12.500" fill="none" stroke="#b77d22" strokeWidth="2" />
      <path d="M27 49c0-6-2-8 0-13 1-3 7-3 8 0 2 5 0 7 0 13z" fill="#b77d22" />
      <circle cx="32" cy="23" r="4" fill="#f5d98d" />
    </>
  ),
  arrowhead: (
    <>
      <path d="M34 4l15 30-10 5v18l-7 4-6-4V39l-9-5z" fill="#55636b" />
      <path d="M34 4L32 61l-6-4V39l-9-5z" fill="#93a5ae" />
      <path d="M34 4l-1 30-16 0z" fill="#b9c8cf" />
      <path d="M41 24l4 7M22 30l4-3" stroke="#a4603a" strokeWidth="2.500" />
    </>
  ),
  whorl: (
    <>
      <path d="M8 30c0-10 11-16 24-16s24 6 24 16v7c0 9-11 15-24 15S8 46 8 37z" fill="#9c5a5c" />
      <ellipse cx="32" cy="29" rx="24" ry="14" fill="#d8979a" />
      <ellipse cx="32" cy="29" rx="8" ry="4.500" fill="#4b2527" />
      <path
        d="M13 42l4 4 3-5M26 46v5M31 47l4 4M35 47l-4 4M41 50l2-6 4 4"
        stroke="#f0c5c4"
        strokeWidth="1.800"
        fill="none"
      />
    </>
  ),
  bracelet: (
    <>
      <path d="M8 36C8 20 19 9 33 9s23 10 23 23l-8 1c0-9-6-16-15-16-10 0-17 8-17 19z" fill="#2c5fa3" />
      <path d="M8 36C8 20 19 9 33 9l1 3C22 12 12 21 11 36z" fill="#8cc3ee" />
      <path d="M8 36l8 0-1 6-4-1zM56 32l-8 1 2 6 4-2z" fill="#17386b" />
      <path d="M20 22l5-5M31 12l4 5M43 14l-2 6M51 22l-6 3" stroke="#bfe0f7" strokeWidth="2" />
      <path d="M22 53l6-3 5 4-7 3z" fill="#4b86c8" />
    </>
  ),
  hryvnia: (
    <>
      <path d="M8 40l11-14 28-13 9 6-10 15-28 13z" fill="#77838a" />
      <path d="M8 40l11-14 28-13 1 6-29 14z" fill="#e6edf0" />
      <path d="M19 33l29-14 8 0-10 15-28 13z" fill="#adb9bf" />
      <path d="M28 33l5 6M34 30l5 6M40 27l5 6" stroke="#5e6a71" strokeWidth="2" />
    </>
  ),
  horseshoe: (
    <>
      <path d="M14 10c-8 16-6 44 18 44s26-28 18-44l-9 3c5 12 4 30-9 30S18 25 23 13z" fill="#5d5a5a" />
      <path d="M14 10c-8 16-6 44 18 44l0-4C12 50 11 26 18 11z" fill="#a49d98" />
      <path d="M15 24h4M16 34l4-2M23 44l3-4M41 44l-3-4M48 34l-4-2M49 24h-4" stroke="#f08a3c" strokeWidth="3" />
      <path d="M27 24c-3-4 2-6 0-10M36 26c-3-4 2-6 0-10" stroke="#f3b36a" strokeWidth="2" fill="none" />
    </>
  ),
  comb: (
    <>
      <path d="M9 24c6-10 40-10 46 0v9H9z" fill="#7c8c4e" />
      <path d="M9 24c6-10 40-10 46 0l-2 1c-8-7-34-7-42 0z" fill="#b7c57f" />
      <path
        d="M12 33v19M18 33v21M24 33v22M30 33v22M36 33v22M42 33v22M48 33v21M53 33v15"
        stroke="#e8dfc3"
        strokeWidth="3"
      />
      <path d="M32 21c4-5 9-4 11-1-3 4-8 4-11 1zM32 21c-4-5-9-4-11-1 3 4 8 4 11 1z" fill="#3d5a30" />
      <path d="M47 30c8 4 5 14 10 20" stroke="#6fbf5a" strokeWidth="1.800" fill="none" />
    </>
  ),
  key: (
    <>
      <path d="M20 6a13 13 0 1 1-.1 0zm0 7a6 6 0 1 0 .1 0z" fill="#8a7a55" fillRule="evenodd" />
      <path d="M11 10a13 13 0 0 0 0 18l4-4a6 6 0 0 1 0-9z" fill="#d6c591" />
      <path d="M26 28l24 26-5 4L22 32z" fill="#a08e61" />
      <path d="M26 28l24 26-2 2L24 30z" fill="#d6c591" />
      <path d="M44 48l8-7 4 5-3 3-2-2-4 4zM38 41l6-5 3 4-6 5z" fill="#8a7a55" />
    </>
  ),
  eye: (
    <>
      <path d="M4 33c12-20 44-20 56 0-12 19-44 19-56 0z" fill="#7a3d12" />
      <path d="M7 32c11-16 39-16 50 0-11 15-39 15-50 0z" fill="#e08a1e" />
      <circle cx="32" cy="32" r="12.500" fill="#f8c44f" />
      <path d="M32 18c4 9 4 19 0 28-4-9-4-19 0-28z" fill="#1c0d06" />
      <path d="M22 24c3-4 6-5 9-5" stroke="#fff0c2" strokeWidth="2.500" fill="none" />
    </>
  ),
};

/** An old thing as a drawing; `hidden` shows only its shape. */
export function FindSign({ id, hidden = false }: { id: string; hidden?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={hidden ? "fs hidden" : "fs"}>
      {drawings[id]}
    </svg>
  );
}

/** Every find has its drawing: checked by a test. */
export const drawn = (id: string): boolean => id in drawings;
