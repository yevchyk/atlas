/**
 * Prices of fighters, and battles that check them. Told in docs/troop-points.md.
 *
 *   pnpm balance                 what everybody costs, and what a building gives in a week
 *   pnpm balance write           counts the prices anew and writes them into content/battle
 *   pnpm balance fight [ids]     every troop against the plain squad on real ground, some minutes
 *   pnpm balance fight open [ids]  the same on bare ground, about a minute
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  billOf,
  fairPrice,
  headsFor,
  type Troop,
  type TroopDwelling,
  type TroopWilds,
  troopSchema,
} from "../../packages/shared/src/index";
import { loadBook, loadContext } from "./arena";
import { measureAll, serve } from "./pool";

const [command = "table", ...rest] = process.argv.slice(2);
const root = fileURLToPath(new URL("../../", import.meta.url));
const path = (name: string) => `${root}content/battle/${name}.json`;
const read = <T>(name: string): T => JSON.parse(readFileSync(path(name), "utf8")) as T;
const print = (line: string) => process.stdout.write(`${line}\n`);

/** Counts everything that follows from the formula and puts it into the content. */
function write(): void {
  const book = loadBook();
  const troops = read<Troop[]>("troops");
  // The file leaves out what is usual; the schema puts it back.
  for (const t of troops) t.points = billOf(troopSchema.parse({ ...t, points: 1 }), book).points;
  const byId = Object.fromEntries(troops.map((t) => [t.id, t]));
  const priced = (id: string): Troop => {
    const troop = byId[id];
    if (!troop) throw new Error(`nobody is called ${id}`);
    return troop;
  };

  const dwellings = read<TroopDwelling[]>("dwellings");
  for (const d of dwellings)
    for (const f of d.fighters)
      f.perWeek = f.share.map((share, level) =>
        share === 0 ? 0 : headsFor(priced(f.troop), ((book.points.week[level] ?? 0) * share) / 100),
      );

  const wilds = read<TroopWilds>("wilds");
  const [least, most] = book.points.find;
  for (const list of Object.values(wilds.byTerrain))
    for (const w of list ?? []) w.joins = [headsFor(priced(w.troop), least), headsFor(priced(w.troop), most)];

  for (const [name, content] of Object.entries({ troops, dwellings, wilds }))
    writeFileSync(path(name), `${JSON.stringify(content, null, 2)}\n`);
  execFileSync("pnpm", ["exec", "biome", "format", "--write", "content/battle"], { cwd: root, stdio: "ignore" });
}

function table(): void {
  const book = loadBook();
  for (const t of Object.values(loadContext().troops)) {
    const { points, life, blow, lines } = billOf(t, book);
    const off = Math.round((100 * points) / fairPrice(t, book.points)) - 100;
    const extra = lines
      .slice(5)
      .map((l) => `${l.id} ${Math.round(l.percent)}`)
      .join(", ");
    print(
      `${t.id.padEnd(15)} ${String(t.count).padStart(3)} × ${(points / t.count).toFixed(1).padStart(5)} = ${String(points).padStart(4)} (${off >= 0 ? "+" : ""}${off}%)  життя ${life}, удар ${blow}; ${extra}`,
    );
  }
  print("");
  for (const d of read<TroopDwelling[]>("dwellings"))
    print(`${d.name}: ${d.fighters.map((f) => `${f.troop} ${f.perWeek.join("/")}`).join(", ")} на тиждень`);
}

async function fight(): Promise<void> {
  const open = rest[0] === "open";
  const ids = (open ? rest.slice(1) : rest).flatMap((r) => r.split(","));
  const book = loadBook();
  const list = Object.values(loadContext().troops).filter((t) => ids.length === 0 || ids.includes(t.id));
  const answers = await measureAll(
    list.map((troop) => ({ troop, ground: open ? "open" : "real", rounds: open ? 4 : 2 })),
  );
  for (const [i, t] of list.entries()) {
    const answer = answers[i];
    if (!answer) continue;
    const { strength, error } = answer;
    const { points } = billOf(t, book);
    const fought = (strength * book.points.plain.points) / 100;
    print(
      `${t.id.padEnd(15)} за формулою ${String(points).padStart(4)}, у бою ${fought.toFixed(0).padStart(4)} ± ${((error * book.points.plain.points) / 100).toFixed(0)}  (${((100 * fought) / points - 100).toFixed(0)}%)`,
    );
  }
}

if (command === "serve") serve();
else if (command === "write") {
  write();
  table();
} else if (command === "fight") await fight();
else table();
