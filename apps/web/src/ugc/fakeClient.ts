import type { CreatureDraft, SubmissionView } from "@atlas/shared";
import { ApiError } from "../api";
import type { UgcClient } from "./client";
import { ugcRules } from "./content";

/** An in-memory card server for the Lab and tests: same answers as the real one for the happy paths. */
export function fakeUgcClient(seed: SubmissionView[] = []): UgcClient {
  const list = [...seed];
  let used = seed.filter((s) => s.submittedAt).length;
  let n = 0;
  const now = () => new Date().toISOString();
  const find = (id: string) => {
    const found = list.find((s) => s.id === id);
    if (!found) throw new ApiError(404, "not_found", "Заявки немає.");
    return found;
  };
  return {
    rules: async () => ({ terms: ugcRules.terms, submissionsPerWeek: ugcRules.submissionsPerWeek }),
    mine: async () => ({
      submissions: list.filter((s) => s.state !== "withdrawn"),
      week: { used, limit: ugcRules.submissionsPerWeek },
    }),
    create: async (draft: CreatureDraft, artId) => {
      const art = artId ? { id: artId, url: artUrls.get(artId) ?? "" } : null;
      const s: SubmissionView = {
        id: `fake-${++n}`,
        state: "draft",
        draft,
        art,
        reason: null,
        submittedAt: null,
        decidedAt: null,
        createdAt: now(),
        updatedAt: now(),
      };
      list.unshift(s);
      return s;
    },
    update: async (id, draft, artId) => {
      const s = find(id);
      Object.assign(s, { draft, art: artId ? { id: artId, url: artUrls.get(artId) ?? "" } : null, updatedAt: now() });
      return s;
    },
    submit: async (id) => {
      if (used >= ugcRules.submissionsPerWeek) throw new ApiError(429, "weekly_limit", "Ліміт на тиждень вичерпано.");
      const s = find(id);
      used++;
      Object.assign(s, { state: "pending_review", submittedAt: now() });
      return s;
    },
    withdraw: async (id) => {
      const s = find(id);
      s.state = "withdrawn";
      return s;
    },
    uploadArt: async (image) => {
      const id = `art-${++n}`;
      artUrls.set(id, URL.createObjectURL(image));
      return { id, url: artUrls.get(id) as string };
    },
  };
}

const artUrls = new Map<string, string>();
