import { useState } from "react";
import { api } from "../api";
import type { Player } from "../auth/session";
import { SoundSwitch } from "../sound/SoundSwitch";
import { Sheet } from "../ui/Sheet";

const roles = { player: "", moderator: "модератор", admin: "адмін" } as const;

/** Who plays, and the few things one needs rarely. */
export function PlayerMenu(p: { player: Player; face: string | null; onLeave: () => void }) {
  const { player, face, onLeave } = p;
  const [open, setOpen] = useState(false);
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
          <nav className="gh-menu" aria-label="Меню гравця">
            <SoundSwitch className="ui-row" text />
            <a className="ui-row" href="#/battles/first">
              Перший бій: навчання
            </a>
            <a className="ui-row" href="#/credits">
              Автори
            </a>
            {import.meta.env.DEV && (
              <a className="ui-row" href="#/lab">
                Лабораторія
              </a>
            )}
            <button type="button" className="ui-row" onClick={logout}>
              Вийти
            </button>
          </nav>
        </Sheet>
      )}
    </>
  );
}
