import { placeSign } from "./places";

/** The line drawing of a place, until a painting of it is there. */
export function PlaceSign({ kind }: { kind: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={placeSign(kind)} />
    </svg>
  );
}
