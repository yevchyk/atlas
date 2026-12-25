import { useState } from "react";
import { api } from "../api";
import type { Player } from "../auth/session";
import { Icon } from "../battle3d/icons";
import { SoundSwitch } from "../sound/SoundSwitch";
import { Report } from "../ui/Report";
import { Sheet } from "../ui/Sheet";

const roles = { player: "", moderator: "модератор", admin: "адмін" } as const;

/** The few things a player needs rarely. */
export function Settings(p: { player: Player; onLeave: () => void; onClose: () => void }) {
  const [report, setReport] = useState(false);
  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    p.onLeave();
  };
  if (report) return <Report onClose={p.onClose} />;
  const role = roles[p.player.role];
  return (
    <Sheet title="Налаштування" aside={role && <span className="ui-plate">{role}</span>} onClose={p.onClose}>
      <nav className="gh-menu" aria-label="Налаштування">
        <SoundSwitch className="ui-row" text />
        <a className="ui-row" href="#/battles/first">
          <Icon name="attack" />
          Перший бій
        </a>
        <button type="button" className="ui-row" onClick={() => setReport(true)}>
          <Icon name="rally" />
          Повідомити про проблему
        </button>
        {p.player.role === "admin" && (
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
  );
}
