import { useEffect, useRef, useState } from "react";
import { type LivingPlayer, livingPlayer } from "./player";
import { plain, scenes } from "./scenes";

/**
 * A painting that lives while it is on the screen. The still picture is always there: it is what remains
 * when the device has no WebGL or the player has asked for less motion.
 */
export function LivingPicture({ id, url, still = false }: { id: string; url: string; still?: boolean }) {
  const picture = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [alive, setAlive] = useState(false);

  useEffect(() => {
    const [img, cv] = [picture.current, canvas.current];
    if (!img || !cv || still || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let gone = false;
    let player: LivingPlayer | null = null;
    const watch = () => (document.hidden ? player?.stop() : player?.play());
    const lean = (e: PointerEvent) => {
      const box = cv.getBoundingClientRect();
      player?.tilt(
        Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1)),
        Math.max(-1, Math.min(1, ((e.clientY - box.top) / box.height) * 2 - 1)),
      );
    };
    const turn = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      player?.tilt(Math.max(-1, Math.min(1, e.gamma / 25)), Math.max(-1, Math.min(1, (e.beta - 45) / 25)));
    };
    img
      .decode()
      .then(() => {
        if (gone) return;
        player = livingPlayer(cv, img, scenes[id] ?? plain);
        if (!player) return;
        player.draw(0);
        player.play();
        setAlive(true);
        document.addEventListener("visibilitychange", watch);
        window.addEventListener("pointermove", lean, { passive: true });
        window.addEventListener("deviceorientation", turn);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      setAlive(false);
      player?.free();
      document.removeEventListener("visibilitychange", watch);
      window.removeEventListener("pointermove", lean);
      window.removeEventListener("deviceorientation", turn);
    };
  }, [id, still]);

  return (
    <span className="fb-living">
      <img ref={picture} src={url} alt="" />
      <canvas ref={canvas} className={alive ? "alive" : ""} />
    </span>
  );
}
