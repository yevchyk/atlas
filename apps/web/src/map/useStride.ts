import type { LatLng } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import { REST_MS, type Stride, stride, walks } from "./stride";

/** Whether the player is on the way right now: then the map matters more than what is written over it. */
export function useStride(position: LatLng | null): boolean {
  const last = useRef<Stride | null>(null);
  const [onFoot, setOnFoot] = useState(false);
  useEffect(() => {
    if (!position) return;
    last.current = stride(last.current, position, Date.now());
    setOnFoot(walks(last.current, Date.now()));
  }, [position]);
  useEffect(() => {
    if (!onFoot) return;
    const look = setInterval(() => setOnFoot(walks(last.current, Date.now())), REST_MS / 5);
    return () => clearInterval(look);
  }, [onFoot]);
  return onFoot;
}
