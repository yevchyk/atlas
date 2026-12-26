import { isLarge, isSoft, type Troop } from "@atlas/shared";

/** Whom a fighter is good against and whom it should keep away from, in the words of a card. It follows from the traits. */
export function edgesOf(troop: Troop): { good: string[]; bad: string[] } {
  const has = (t: Troop["traits"][number]) => troop.traits.includes(t);
  const good: string[] = [];
  const bad: string[] = [];
  if (has("anti-large")) good.push("кінноти й велетнів");
  if (has("anti-infantry")) good.push("піхоти");
  if (has("anti-air")) good.push("летючих");
  if (has("armour-piercing")) good.push("важких лат");
  if (has("shielded")) good.push("стрільців здалеку");
  if (has("brace") && !has("anti-large")) good.push("навали");
  if (has("breaker") || (troop.shot?.walls ?? 0) >= 100) good.push("стін і веж");
  if (has("fearless")) good.push("тих, хто лякає");
  // Whoever is quick gets to those who shoot before they shoot twice.
  if (!isSoft(troop) && troop.speed >= 7 && troop.attack !== "magic-area") good.push("стрільців і гармат");

  if (isLarge(troop)) bad.push("списів");
  if (has("flies")) bad.push("стрільців, що б'ють летючих");
  if (troop.shot) bad.push("усіх, хто підійшов упритул");
  else if (isSoft(troop)) bad.push("кінноти й зграй");
  else if (has("charge")) bad.push("стіни щитів");
  if (troop.count >= 40) bad.push("широкого замаху");
  if (troop.defense >= 7) bad.push("тих, хто пробиває лати");
  if (bad.length === 0 && !isLarge(troop)) bad.push("тих, хто б'є піхоту");
  return { good: good.slice(0, 3), bad: bad.slice(0, 2) };
}
