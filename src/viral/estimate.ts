import type { SocialPlatform } from "../discover/instagram";

/** Dollars per 1,000 items, measured from real runs on 2026-11-27 (TikTok $0.371 and Instagram $0.26 for 100 items each). Estimates only. */
export const PRICE_PER_1000_USD: Record<SocialPlatform, number> = { tiktok: 3.7, instagram: 2.6 };
export const FREE_MONTHLY_CREDIT_USD = 5;

export interface Estimate { items: number; perRunUsd: number; perMonthUsd: number }

/** What a run asks for at most, and roughly what it costs (about 30 runs a month when Auto is on). */
export function estimate(platform: SocialPlatform, hashtagCount: number, perHashtag: number): Estimate {
  const items = hashtagCount * perHashtag;
  const perRunUsd = (items * PRICE_PER_1000_USD[platform]) / 1000;
  return { items, perRunUsd, perMonthUsd: perRunUsd * 30 };
}

/** "$3.80" style; very small amounts keep a cent so they never read as free. */
export const usd = (n: number): string => `$${n < 0.01 && n > 0 ? "0.01" : n.toFixed(2)}`;
