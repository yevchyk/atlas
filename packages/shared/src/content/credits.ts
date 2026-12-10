import type { AssetEntry } from "./schemas";

export interface CreditLine {
  author: string;
  license: string;
  count: number;
}

/** Groups manifest entries by source, then by author + license, keeping first-seen order. */
export function groupCredits(assets: AssetEntry[]): Map<AssetEntry["source"], CreditLine[]> {
  const groups = new Map<AssetEntry["source"], Map<string, CreditLine>>();
  for (const asset of assets) {
    const bySource = groups.get(asset.source) ?? new Map<string, CreditLine>();
    const key = `${asset.author}\u0000${asset.license}`;
    const line = bySource.get(key) ?? { author: asset.author, license: asset.license, count: 0 };
    line.count += 1;
    bySource.set(key, line);
    groups.set(asset.source, bySource);
  }
  return new Map([...groups].map(([source, lines]) => [source, [...lines.values()]]));
}
