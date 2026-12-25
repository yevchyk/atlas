import { extraOutposts, type PlayerProgress, playerRulesSchema } from "@atlas/shared";
import { useEffect, useState } from "react";
import castleRules from "../../../../content/castle/rules.json";
import playerJson from "../../../../content/player.json";
import { sound } from "../sound/player";
import { Moment } from "../ui/Moment";
import { tell } from "../ui/news";
import { Price } from "../ui/Resource";

const rules = playerRulesSchema.parse(playerJson);
const keyOf = (player: string) => `atlas.level.${player}`;
const giftOf = (level: number) => rules.levels[level - 1]?.gift ?? {};

/** What a level opens, in words. */
export function opens(level: number): string[] {
  const news: string[] = [];
  if (extraOutposts(level, rules) > extraOutposts(level - 1, rules)) news.push("Можна тримати ще один аванпост.");
  if (level === castleRules.siege.minPlayerLevel) news.push("Відкрито облоги чужих замків.");
  return news;
}

/** A new level does not come in silence. What was the last one seen stays on the device. */
export function LevelUp({ player, progress }: { player: string; progress: PlayerProgress | null }) {
  const [shown, setShown] = useState<number | null>(null);
  const level = progress?.level;
  useEffect(() => {
    if (level === undefined) return;
    try {
      const seen = Number(localStorage.getItem(keyOf(player)) ?? 0);
      localStorage.setItem(keyOf(player), String(level));
      // On a new device the level is simply known.
      if (seen === 0 || level <= seen) return;
    } catch {
      return;
    }
    tell({
      id: `level.${player}.${level}`,
      sign: <b className="gh-new-level">{level}</b>,
      say: `Рівень ${level}`,
      about: opens(level)[0] ?? "Новий рівень",
      gains: giftOf(level),
      open: () => setShown(level),
    });
    sound.play("horn", { rate: 1.1, volume: 0.7 });
    sound.shake([30, 50, 80]);
  }, [player, level]);
  if (shown === null) return null;
  const gift = giftOf(shown);
  return (
    <Moment
      over="Новий рівень"
      title={`Рівень ${shown}`}
      art={<b className="gh-new-level">{shown}</b>}
      onClose={() => setShown(null)}
    >
      {opens(shown).map((text) => (
        <p key={text}>{text}</p>
      ))}
      {Object.keys(gift).length > 0 && (
        <div className="tr-late">
          <small>Подарунок уже в скарбниці</small>
          <Price of={gift} />
        </div>
      )}
    </Moment>
  );
}
