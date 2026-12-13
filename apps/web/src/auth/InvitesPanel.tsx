import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api";

interface Invite {
  id: string;
  code: string;
  usesLeft: number;
  maxUses: number;
  expiresAt: string | null;
  note: string | null;
  usedBy: string[];
}

/** Admin only: create invite codes for the closed alpha and see who used them. */
export function InvitesPanel() {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [uses, setUses] = useState(1);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      setInvites((await api<{ invites: Invite[] }>("/admin/invites")).invites);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setError("");
    try {
      await api("/admin/invites", { method: "POST", body: { uses, note: note.trim() || null } });
      setNote("");
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
    }
  };

  const share = async (code: string) => {
    const link = `${window.location.origin}${window.location.pathname}?invite=${code}`;
    try {
      if (navigator.share) await navigator.share({ title: "Atlas", text: `Код запрошення: ${code}`, url: link });
      else await navigator.clipboard.writeText(link);
      setCopied(code);
    } catch {
      // The player closed the share sheet.
    }
  };

  return (
    <details className="invites">
      <summary>Запрошення (адмін)</summary>
      <p>
        <label>
          Використань{" "}
          <input
            type="number"
            min={1}
            max={100}
            value={uses}
            onChange={(event) => setUses(Number(event.target.value) || 1)}
          />
        </label>{" "}
        <label>
          Для кого <input value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
        </label>{" "}
        <button type="button" onClick={create}>
          Створити код
        </button>
      </p>
      {error && <p className="error">{error}</p>}
      <ul className="invite-list">
        {invites.map((invite) => (
          <li key={invite.id}>
            <code>{invite.code}</code> — лишилось {invite.usesLeft} з {invite.maxUses}
            {invite.expiresAt && <> до {new Date(invite.expiresAt).toLocaleDateString("uk-UA")}</>}
            {invite.note && <> · {invite.note}</>}
            {invite.usedBy.length > 0 && <span className="muted"> · {invite.usedBy.join(", ")}</span>}{" "}
            {invite.usesLeft > 0 && (
              <button type="button" onClick={() => share(invite.code)}>
                {copied === invite.code ? "Готово ✓" : "Поділитися"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
