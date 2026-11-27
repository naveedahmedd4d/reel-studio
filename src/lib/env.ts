import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

/**
 * Fill `env` from .env-style texts, highest priority first. A variable that is missing OR empty is
 * filled; one that already has a value is never replaced. Empty counts as unset on purpose: a blank
 * `YOUTUBE_API_KEY=` placeholder in .env.local must not hide the real key stored in .env.
 */
export type EnvMap = Record<string, string | undefined>;

export function applyEnvTexts(env: EnvMap, texts: string[]): void {
  for (const text of texts) {
    for (const [key, value] of Object.entries(parse(text))) {
      if (value && !env[key]) env[key] = value;
    }
  }
}

/** Load `.env.local` then `.env` from `dir` into process.env (real environment variables win). */
export function loadEnv(dir: string = process.cwd(), env: EnvMap = process.env): void {
  const texts = [".env.local", ".env"].flatMap((f) => {
    const p = path.join(dir, f);
    return existsSync(p) ? [readFileSync(p, "utf8")] : [];
  });
  applyEnvTexts(env, texts);
}
