import { describe, expect, it } from "vitest";
import { assertTransition, canTransition, isFinalState, submissionStates } from "./submission";

describe("submission states", () => {
  it("follow draft → submitted → review → decision", () => {
    expect(canTransition("draft", "submitted")).toBe(true);
    expect(canTransition("submitted", "pending_review")).toBe(true);
    expect(canTransition("submitted", "ai_rejected")).toBe(true);
    expect(canTransition("pending_review", "approved")).toBe(true);
    expect(canTransition("pending_review", "rejected")).toBe(true);
  });

  it("let the author withdraw only before a decision", () => {
    expect(canTransition("draft", "withdrawn")).toBe(true);
    expect(canTransition("pending_review", "withdrawn")).toBe(true);
    expect(canTransition("approved", "withdrawn")).toBe(false);
    expect(canTransition("submitted", "withdrawn")).toBe(false);
  });

  it("never skip review or reopen a decision", () => {
    expect(() => assertTransition("draft", "approved")).toThrow("cannot go from draft to approved");
    expect(() => assertTransition("submitted", "approved")).toThrow();
    for (const from of ["approved", "rejected", "ai_rejected", "withdrawn"] as const) {
      expect(isFinalState(from)).toBe(true);
      for (const to of submissionStates) expect(canTransition(from, to)).toBe(false);
    }
  });
});
