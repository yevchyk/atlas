import { useSyncExternalStore } from "react";
import { Icon } from "../battle3d/icons";
import { sound } from "./player";

export const useSound = (): boolean =>
  useSyncExternalStore(
    (f) => sound.watch(f),
    () => sound.enabled,
  );

/** One switch for what is heard and what is felt. */
export function SoundSwitch({ className = "fb-round", text = false }: { className?: string; text?: boolean }) {
  const on = useSound();
  return (
    <button
      type="button"
      className={className}
      aria-pressed={on}
      aria-label="Звук і вібрація"
      onClick={() => {
        sound.enabled = !on;
      }}
    >
      <Icon name={on ? "sound" : "mute"} />
      {text && <span>{on ? "Звук і вібрація" : "Без звуку"}</span>}
    </button>
  );
}
