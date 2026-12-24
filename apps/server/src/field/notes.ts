import type { FieldEvent, FieldSide, Squad } from "@atlas/battle/field";
import type { NoteView } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";

export interface NoteText {
  title: string;
  text: string;
}

/** What to tell a player about an event of their battle. */
export function noteOf(
  event: FieldEvent,
  battle: { name: string; side: FieldSide; squads: readonly Squad[] },
): NoteText | null {
  const title = battle.name;
  const name = (id: string) => {
    const squad = battle.squads.find((s) => s.id === id);
    return squad?.hero?.name ?? squad?.name ?? "Загін";
  };
  switch (event.type) {
    case "over":
      if (event.winner === "draw") return { title, text: "Бій скінчився: обидва війська розійшлися." };
      return { title, text: event.winner === battle.side ? "Перемога! Поле твоє." : "Військо відступило з поля." };
    case "shaken": {
      const squad = battle.squads.find((s) => s.id === event.squad);
      const morale = Math.max(0, Math.round((squad?.morale ?? 0) / 100));
      return { title, text: `${name(event.squad)}: хитається, ${morale} духу.` };
    }
    case "fled":
      return { title, text: `${name(event.squad)}: тікає з бою.` };
    case "dead":
      return { title, text: `${name(event.squad)}: загинув до останнього.` };
    case "breach":
      return { title, text: "Стіну проламано." };
    case "condition":
      return {
        title,
        text: `${name(event.squad)}: ${event.when === "enemy-near" ? "ворог поруч, іде в бій." : "дух падає, відходить."}`,
      };
    default:
      return null;
  }
}

/** Something that carries a note to the player's phone (web push plugs in here). Called after the note is saved. */
export type NoteCarrier = (playerId: string, note: NoteText & { ref: string }) => Promise<void> | void;
let carry: NoteCarrier = () => undefined;
export function setNoteCarrier(carrier: NoteCarrier): void {
  carry = carrier;
}
export function carryNote(playerId: string, note: NoteText & { ref: string }): void {
  // A slow or broken push service must not slow down or break the battle.
  void Promise.resolve()
    .then(() => carry(playerId, note))
    .catch(() => undefined);
}

export async function saveNote(
  client: PoolClient,
  playerId: string,
  ref: string,
  note: NoteText,
  kind: NoteView["kind"] = "battle",
): Promise<void> {
  await client.query("INSERT INTO notes (player_id, kind, ref, title, body) VALUES ($1, $2, $3, $4, $5)", [
    playerId,
    kind,
    ref,
    note.title,
    note.text,
  ]);
}

export async function listNotes(pool: Pool, playerId: string, limit = 30): Promise<NoteView[]> {
  const { rows } = await pool.query<{
    id: string;
    kind: NoteView["kind"];
    ref: string;
    title: string;
    body: string;
    created_at: Date;
    read_at: Date | null;
  }>(
    "SELECT id, kind, ref, title, body, created_at, read_at FROM notes WHERE player_id = $1 ORDER BY id DESC LIMIT $2",
    [playerId, limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind,
    ref: r.ref,
    title: r.title,
    text: r.body,
    at: r.created_at.toISOString(),
    read: r.read_at !== null,
  }));
}

/** Marks everything up to `lastId` as read. */
export async function readNotes(pool: Pool, playerId: string, lastId: number): Promise<void> {
  await pool.query("UPDATE notes SET read_at = now() WHERE player_id = $1 AND id <= $2 AND read_at IS NULL", [
    playerId,
    lastId,
  ]);
}
