import {
  type FieldOrder,
  type FieldView,
  formatOf,
  orderProblem,
  type Squad,
  said,
  skillMoment,
  skillRests,
} from "@atlas/battle/field";
import type { FieldRules, Skill } from "@atlas/shared";
import type { Roster } from "./data";
import { Icon } from "./icons";
import { span } from "./time";

/** What a skill does, in words: how long it works is told in the time of the battle, or of a quick one. */
export const skillText = (skill: Skill, rules: FieldRules, format: FieldView["format"] = "quick"): string =>
  skill.about.replace("{t}", span(skill.ticks * formatOf(rules, format).tickSeconds));

/** The sign of a skill follows from what it does: there are more skills than anybody would learn signs. */
export function signOfSkill(skill: Skill): string {
  if (skill.mend) return "regrowth";
  if (skill.fright) return "skull";
  if (skill.blow) return "attack";
  if (skill.foes) return "fog";
  const { harder = 0, tougher = 0, shotproof = 0, faster = 0 } = { ...skill.friends, ...skill.own };
  if (Math.max(tougher, shotproof) > Math.max(harder, faster)) return "hold";
  return faster > harder ? "speed" : "zeal";
}

/** What this squad can do once in a while: one touch, then a rest. It shines when the moment is right. */
export function SkillKey(p: {
  squad: Squad;
  view: FieldView;
  roster: Roster;
  onOrder: (order: FieldOrder) => boolean;
}) {
  const { squad, view, roster } = p;
  const { context } = roster;
  const id = context.troops[squad.troop]?.skill;
  const skill = id === undefined ? undefined : context.rules.skills[id];
  if (!skill) return null;
  const order: FieldOrder = { type: "skill", squads: [squad.id] };
  const rests = skillRests(view, squad);
  const waits = said(view, squad.id);
  const problem = orderProblem(view, squad.side, order, context);
  const seconds = formatOf(context.rules, view.format).tickSeconds;
  return (
    <button
      type="button"
      className={`fb-spell fb-stand fb-skill ${waits ? "on" : ""} ${!waits && skillMoment(view, squad, skill, context) ? "ready" : ""}`}
      disabled={rests > 0 || (problem !== null && problem !== "no-points" && problem !== "nobody-near")}
      onClick={() => p.onOrder(order)}
      aria-label={`${skill.name}. ${skillText(skill, context.rules, view.format)}`}
      title={skill.name}
    >
      <Icon name={signOfSkill(skill)} size={15} />
      <small>{rests > 0 ? span(rests * seconds) : skill.name}</small>
    </button>
  );
}
