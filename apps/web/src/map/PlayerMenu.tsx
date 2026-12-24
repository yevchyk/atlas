import type { PlayerProgress } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Player } from "../auth/session";
import { Icon } from "../battle3d/icons";
import { SoundSwitch } from "../sound/SoundSwitch";
import { Report } from "../ui/Report";

const roles = { player: "", moderator: "модератор", admin: "адмін" } as const;

const share = ({ xp, from, next }: PlayerProgress) => (next === null ? 100 : ((xp - from) / (next - from)) * 100);

/** Who plays, and the few things one needs rarely. */
export function PlayerMenu({
  player,
  progress,
  onLeave,
}: {
  player: Player;
  /** Null while the server has not told yet. */
  progress: PlayerProgress | null;
  onLeave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    onLeave();
  };
  return (
    <div className="gh-me" ref={box}>
      <button type="button" aria-expanded={open} aria-label="Меню" onClick={() => setOpen(!open)}>
        <Icon name="menu" size={20} />
      </button>
      {open && (
        <div className="fb-panel gh-menu">
          <p>
            <b>{player.name}</b>
            <small>{roles[player.role]}</small>
          </p>
          <SoundSwitch className="gh-sound" text />
          {progress && (
            <p className="gh-level">
              <span>Рівень {progress.level}</span>
              <span className="fb-bar">
                <i style={{ width: `${share(progress)}%` }} />
              </span>
              <small>{progress.next === null ? "найвищий" : `${progress.xp} з ${progress.next}`}</small>
            </p>
          )}
          <a href="#/battles/first">Перший бій: навчання</a>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setReport(true);
            }}
          >
            Повідомити про проблему
          </button>
          {player.role === "admin" && <a href="#/reports">Повідомлення гравців</a>}
          <a href="#/credits">Автори</a>
          {import.meta.env.DEV && <a href="#/lab">Лабораторія</a>}
          <button type="button" onClick={logout}>
            Вийти
          </button>
        </div>
      )}
      {report && <Report onClose={() => setReport(false)} />}
    </div>
  );
}
