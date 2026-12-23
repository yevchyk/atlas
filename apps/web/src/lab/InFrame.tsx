import type { ReactNode } from "react";

/** A screen of the game inside a page of the Lab: a frame of its own holds everything that sticks to the window. */
export function InFrame({ children }: { children: ReactNode }) {
  return <div className="lab-frame">{children}</div>;
}
