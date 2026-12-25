import { type ReactNode, useEffect, useState } from "react";

const CALM_MS = 1_100;
const signs = ["pointerdown", "pointermove", "wheel", "keydown"] as const;

/** What comes by itself waits until nobody touches the screen: it must not jump up under a finger. */
export function WhenCalm({ children }: { children: ReactNode }) {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (calm) return;
    let timer = setTimeout(() => setCalm(true), CALM_MS);
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setCalm(true), CALM_MS);
    };
    for (const sign of signs) window.addEventListener(sign, wait, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      for (const sign of signs) window.removeEventListener(sign, wait, { capture: true });
    };
  }, [calm]);
  return calm ? children : null;
}
