import type { CreatureDraft } from "./draft";

/**
 * Life of a player's card submission:
 *   draft → submitted → ai_rejected | pending_review → approved | rejected
 * The author can withdraw a draft or a submission waiting for review. Rejections are final:
 * the author starts a new draft (a copy) instead, which counts as a new submission.
 */
export const submissionStates = [
  "draft",
  "submitted",
  "ai_rejected",
  "pending_review",
  "approved",
  "rejected",
  "withdrawn",
] as const;
export type SubmissionState = (typeof submissionStates)[number];

const transitions: Record<SubmissionState, readonly SubmissionState[]> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["ai_rejected", "pending_review"],
  pending_review: ["approved", "rejected", "withdrawn"],
  ai_rejected: [],
  approved: [],
  rejected: [],
  withdrawn: [],
};

export const canTransition = (from: SubmissionState, to: SubmissionState): boolean => transitions[from].includes(to);

export class InvalidTransition extends Error {
  constructor(
    public from: SubmissionState,
    public to: SubmissionState,
  ) {
    super(`submission cannot go from ${from} to ${to}`);
  }
}

/** Throws unless the move is allowed. Every state change of a submission goes through here. */
export function assertTransition(from: SubmissionState, to: SubmissionState): void {
  if (!canTransition(from, to)) throw new InvalidTransition(from, to);
}

export const isFinalState = (state: SubmissionState): boolean => transitions[state].length === 0;

/** What the author sees about their submission. */
export interface SubmissionView {
  id: string;
  state: SubmissionState;
  draft: CreatureDraft;
  art: { id: string; url: string } | null;
  /** Why it was rejected (by the filter or a moderator). */
  reason: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const submissionStateNames: Record<SubmissionState, string> = {
  draft: "чернетка",
  submitted: "подано",
  ai_rejected: "відхилено фільтром",
  pending_review: "чекає модератора",
  approved: "схвалено",
  rejected: "відхилено модератором",
  withdrawn: "відкликано",
};
