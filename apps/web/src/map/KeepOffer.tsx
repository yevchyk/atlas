import { useEffect, useState } from "react";
import { Keep } from "../auth/Keep";
import type { Player } from "../auth/session";
import { Icon } from "../battle3d/icons";
import { tell } from "../ui/news";

const key = "atlas.keep.asked";
const DAY = 24 * 60 * 60 * 1000;

/** Asked once in three days, and never before there is something to lose. */
export function isTime(asked: string | null, now: number): boolean {
  const last = Number(asked);
  return !asked || !Number.isFinite(last) || now - last > 3 * DAY;
}

/** A game that began with a name alone lives on this phone only: once there is a castle, the strip says so. */
export function KeepOffer({
  player,
  castle,
  onKept,
}: {
  player: Player;
  castle: boolean;
  onKept: (p: Player) => void;
}) {
  const [open, setOpen] = useState(false);
  const due = castle && player.email === null;
  useEffect(() => {
    if (!due) return;
    try {
      if (!isTime(localStorage.getItem(key), Date.now())) return;
      localStorage.setItem(key, String(Date.now()));
    } catch {
      // A private window forgets everything: the more reason to say it.
    }
    tell({
      id: "keep",
      sign: <Icon name="chest" size={34} />,
      say: "Збережи гру",
      about: "Пошта й пароль, і замок відкриється на будь-якому телефоні.",
      open: () => setOpen(true),
    });
  }, [due]);
  return open && due ? <Keep onKept={onKept} onClose={() => setOpen(false)} /> : null;
}
