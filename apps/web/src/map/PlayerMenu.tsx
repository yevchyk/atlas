import type { PlayerProgress } from "@atlas/shared";
import { useState } from "react";
import { api } from "../api";
import type { Player } from "../auth/session";
import { Icon } from "../battle3d/icons";
import { SoundSwitch } from "../sound/SoundSwitch";
import { Report } from "../ui/Report";
import { Sheet } from "../ui/Sheet";
import { Diary } from "./Diary";

const roles = { player: "", moderator: "модератор", admin: "адмін" } as const;

const share = ({ xp, from, next }: PlayerProgress) => (next === null ? 100 : ((xp - from) / (next - from)) * 100);

/** Who plays, and the few things one needs rarely. */
interface Props {
  player: Player;
  face: string | null;
  /** Null while the server has not told yet. */
  progress: PlayerProgress | null;
  onLeave: () => void;
}

export function PlayerMenu({ player, face, progress, onLeave }: Props) {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState(false);
  const [diary, setDiary] = useState(false);
  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    onLeave();
  };
  return (
    <>
      <button
        type="button"
        className="gh-me"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Меню"
        onClick={() => setOpen(true)}
      >
        {face && <img src={face} alt="" draggable={false} />}
      </button>
      {open && (
        <Sheet
          title={player.name}
          face
          art={face && <img src={face} alt="" />}
          aside={roles[player.role] && <span className="ui-plate">{roles[player.role]}</span>}
          onClose={() => setOpen(false)}
        >
          {progress && (
            <p className="gh-level">
              <b>Рівень {progress.level}</b>
              <small>{progress.next === null ? "найвищий" : `${progress.xp} з ${progress.next} досвіду`}</small>
              <span className="fb-bar">
                <i style={{ width: `${share(progress)}%` }} />
              </span>
            </p>
          )}
          <nav className="gh-menu" aria-label="Меню гравця">
            <button
              type="button"
              className="ui-row"
              onClick={() => {
                setOpen(false);
                setDiary(true);
              }}
            >
              <Icon name="chest" />
              Щоденник мандрівника
            </button>
            <SoundSwitch className="ui-row" text />
            <a className="ui-row" href="#/battles/first">
              <Icon name="attack" />
              Перший бій
            </a>
            <button
              type="button"
              className="ui-row"
              onClick={() => {
                setOpen(false);
                setReport(true);
              }}
            >
              <Icon name="rally" />
              Повідомити про проблему
            </button>
            {player.role === "admin" && (
              <a className="ui-row" href="#/reports">
                <Icon name="chest" />
                Повідомлення гравців
              </a>
            )}
            <a className="ui-row" href="#/credits">
              <Icon name="star" />
              Автори
            </a>
            {import.meta.env.DEV && (
              <a className="ui-row" href="#/lab">
                <Icon name="menu" />
                Лабораторія
              </a>
            )}
            <button type="button" className="ui-row" onClick={logout}>
              <Icon name="lock" />
              Вийти
            </button>
          </nav>
        </Sheet>
      )}
      {diary && <Diary onClose={() => setDiary(false)} />}
      {report && <Report onClose={() => setReport(false)} />}
    </>
  );
}
