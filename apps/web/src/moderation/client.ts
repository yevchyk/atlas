import type { CreatureDraft } from "@atlas/shared";
import { api } from "../api";

export interface QueueItem {
  id: string;
  authorName: string;
  draft: CreatureDraft;
  art: { id: string; url: string } | null;
  filterFlags: string[];
  cost: number;
  budget: number | null;
  submittedAt: string;
  authorHistory: { approved: number; rejected: number };
}

export interface FeedbackItem {
  id: string;
  playerName: string;
  kind: "bug" | "idea" | "other";
  text: string;
  page: string | null;
  userAgent: string | null;
  screen: string | null;
  createdAt: string;
}

/** What the moderator screen asks the server. The Lab passes an in-memory fake. */
export interface ModerationClient {
  queue(): Promise<QueueItem[]>;
  approve(id: string, edits: { name?: string; lore?: string }): Promise<void>;
  reject(id: string, reason: string): Promise<void>;
  feedback(): Promise<FeedbackItem[]>;
}

export const serverModerationClient: ModerationClient = {
  queue: async () => (await api<{ queue: QueueItem[] }>("/moderation/queue")).queue,
  approve: async (id, edits) => {
    await api(`/moderation/submissions/${id}/approve`, { method: "POST", body: edits });
  },
  reject: async (id, reason) => {
    await api(`/moderation/submissions/${id}/reject`, { method: "POST", body: { reason } });
  },
  feedback: async () => (await api<{ feedback: FeedbackItem[] }>("/admin/feedback")).feedback,
};
