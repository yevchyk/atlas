import type { CreatureDraft, SubmissionView } from "@atlas/shared";
import { ApiError, api } from "../api";

export interface UgcTerms {
  version: string;
  points: string[];
}

export interface MySubmissions {
  submissions: SubmissionView[];
  week: { used: number; limit: number };
}

export interface UploadedArt {
  id: string;
  url: string;
}

/** Everything the card creator asks the server. The Lab passes an in-memory fake. */
export interface UgcClient {
  rules(): Promise<{ terms: UgcTerms; submissionsPerWeek: number }>;
  mine(): Promise<MySubmissions>;
  create(draft: CreatureDraft, artId: string | null): Promise<SubmissionView>;
  update(id: string, draft: CreatureDraft, artId: string | null): Promise<SubmissionView>;
  submit(id: string, termsVersion: string): Promise<SubmissionView>;
  withdraw(id: string): Promise<SubmissionView>;
  uploadArt(image: Blob): Promise<UploadedArt>;
}

const json = (body: unknown) => ({ method: "POST", body });

export const serverUgcClient: UgcClient = {
  rules: () => api("/ugc/rules"),
  mine: () => api("/ugc/submissions/mine"),
  create: async (draft, artId) =>
    (await api<{ submission: SubmissionView }>("/ugc/submissions", json({ draft, artId }))).submission,
  update: async (id, draft, artId) =>
    (await api<{ submission: SubmissionView }>(`/ugc/submissions/${id}`, { method: "PUT", body: { draft, artId } }))
      .submission,
  submit: async (id, termsVersion) =>
    (await api<{ submission: SubmissionView }>(`/ugc/submissions/${id}/submit`, json({ acceptTerms: termsVersion })))
      .submission,
  withdraw: async (id) =>
    (await api<{ submission: SubmissionView }>(`/ugc/submissions/${id}/withdraw`, json({}))).submission,
  uploadArt: async (image) => {
    const response = await fetch("/api/ugc/art", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": image.type || "application/octet-stream" },
      body: image,
    });
    const data = (await response.json().catch(() => ({}))) as { art?: UploadedArt; error?: string; message?: string };
    if (!response.ok || !data.art) {
      throw new ApiError(response.status, data.error ?? "error", data.message ?? "Не вдалося завантажити картинку.");
    }
    return data.art;
  },
};

/**
 * Phone photos are often 4000 px and several megabytes. Crop the middle square and scale it to `size`
 * before uploading: smaller upload over mobile data, and always within the server's limits.
 */
export async function prepareArt(file: Blob, size = 1024): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const target = Math.min(size, side);
  const canvas = document.createElement("canvas");
  canvas.width = target;
  canvas.height = target;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, target, target);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))), "image/jpeg", 0.9),
  );
}
