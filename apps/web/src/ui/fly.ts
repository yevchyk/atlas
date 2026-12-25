import "./fly.css";

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const middle = (el: Element) => {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};

/**
 * Little pictures fly to where a thing is kept: coins into the purse, faces into the army. Only a sight: it knows
 * nothing of what was really taken.
 */
export function fly(from: Element, to: Element | null, pictures: readonly string[]): void {
  if (!to || pictures.length === 0 || still() || !document.body.animate) return;
  const [a, b] = [middle(from), middle(to)];
  const way = 640;
  const gap = 42;
  pictures.forEach((url, i) => {
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    img.className = "ui-fly";
    document.body.append(img);
    // They burst out like seeds of a sunflower: never one on another.
    const turn = i * 2.4;
    const out = 16 + 9 * Math.sqrt(i);
    const [x, y] = [a.x + Math.cos(turn) * out, a.y + Math.sin(turn) * out * 0.7 - 12];
    img
      .animate(
        [
          { transform: `translate(${a.x}px, ${a.y}px) scale(0.5)`, opacity: 0, easing: "ease-out" },
          { transform: `translate(${x}px, ${y}px) scale(1.1)`, opacity: 1, offset: 0.34, easing: "ease-in" },
          { transform: `translate(${b.x}px, ${b.y}px) scale(0.6)`, opacity: 1 },
        ],
        { duration: way, delay: i * gap, fill: "both" },
      )
      .finished.then(
        () => img.remove(),
        () => img.remove(),
      );
  });
  to.animate([{ scale: 1 }, { scale: 1.18 }, { scale: 1 }], {
    duration: 320,
    delay: way + ((pictures.length - 1) * gap) / 2,
    easing: "ease-out",
  });
}
