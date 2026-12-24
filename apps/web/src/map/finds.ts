import { type FindRules, findRulesSchema } from "@atlas/shared";
import json from "../../../../content/world/finds.json";

/** Old things from chests, by shelves. */
export const findRules: FindRules = findRulesSchema.parse(json);
export const findOf = (id: string) => findRules.shelves.flatMap((s) => s.finds).find((f) => f.id === id);
