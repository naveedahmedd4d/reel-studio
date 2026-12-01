import type { JobType } from "../jobs/logic";
import { SLUG_RE } from "../lib/security";

/** What a job needs on the local disk before it runs (`pull`) and what it may have produced (`push`). */
export interface SyncPlan {
  pull: string[];
  push: string[];
}

/** Same rule the job payload uses for music (see jobs/logic.ts). */
const MUSIC_RE = /^(music\/[^/\\]+|PERSONAL\/music)\.(mp3|m4a|wav|aac)$/i;
const REEL_JOBS: readonly JobType[] = ["analyze", "write_script", "ingest_clips", "align", "build", "preview", "fetch_transcript", "extract_story", "write_story", "narrate"];

const isPlainKey = (k: string): boolean => k.length > 0 && !k.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(k) && !k.split(/[\\/]/).includes("..");

/**
 * Which folders to copy around a job. Jobs keep using plain DATA_DIR paths, so no job code changes: the worker
 * pulls these before the job and pushes the reel folder after it. Returns null for jobs that touch no reel folder.
 * Throws when the payload does not name a safe reel, so a bad payload can never reach another reel's files.
 */
export function syncPlan(type: JobType, payload: unknown): SyncPlan | null {
  if (!REEL_JOBS.includes(type)) return null;
  const p = (payload ?? {}) as { reelSlug?: unknown; music?: unknown; folder?: unknown };
  if (typeof p.reelSlug !== "string" || !SLUG_RE.test(p.reelSlug)) throw new Error("sync: invalid reel slug in the job payload");
  const reel = `projects/${p.reelSlug}/`;
  const pull = [reel];
  if (type === "write_script" || type === "write_story" || type === "narrate") pull.push("characters.json");
  if (type === "write_story") pull.push("clip-site.json");
  if ((type === "build" || type === "preview") && p.music !== undefined) {
    if (typeof p.music !== "string" || !MUSIC_RE.test(p.music)) throw new Error("sync: invalid music key in the job payload");
    pull.push(p.music);
  }
  if (type === "ingest_clips" && p.folder !== undefined) {
    if (typeof p.folder !== "string" || !isPlainKey(p.folder)) throw new Error("sync: invalid clips folder in the job payload");
    pull.push(`${p.folder.replace(/[\\/]+$/, "")}/`);
  }
  return { pull, push: [reel] };
}
