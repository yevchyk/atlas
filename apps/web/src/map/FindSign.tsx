import { thingOf } from "../ui/art";

/** An old thing from a chest; one that is not found yet is only a shadow on the shelf. */
export function FindSign({ id, hidden = false }: { id: string; hidden?: boolean }) {
  const url = thingOf(id);
  return url && <img className={hidden ? "fs hidden" : "fs"} src={url} alt="" draggable={false} />;
}
