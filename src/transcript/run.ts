import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { LocalFiles } from "../files";
import { dataDir } from "../analyze/run";
import { getReelBySlug } from "../db/queries";
import { runYtdlp, ytdlpAvailable } from "../discover/providers";
import type { Db } from "../jobs/queue";
import type { JobContext } from "../worker/handlers";
import { saveTranscript } from "./store";
import { chooseSubtitleFile, languagePreference, subtitleArgs } from "./subtitles";
import { normalizeYoutubeUrl } from "./youtube";

const BASE = "captions";

/**
 * fetch_transcript: read the captions of one YouTube video (never the video or its audio) and save them as the reel's
 * transcript. Uploaded captions are tried first, then YouTube's automatic ones. The text can be edited afterwards.
 */
export async function fetchTranscript({ job, log }: JobContext, db: Db): Promise<void> {
  const { reelSlug, url } = job.payload as { reelSlug: string; url: string };
  const clean = normalizeYoutubeUrl(url);
  if (!clean) throw new Error("only a link to a single YouTube video works here");
  if (!ytdlpAvailable()) throw new Error("yt-dlp is not installed (see the README), so the captions cannot be fetched");
  const reel = await getReelBySlug(db, reelSlug);

  const dir = path.join(dataDir(), "projects", reelSlug, "source", "fetch");
  rmSync(dir, { recursive: true, force: true }); // never pick up captions left by an earlier fetch
  mkdirSync(dir, { recursive: true });

  const prefer = languagePreference(reel.language);
  let file: string | null = null;
  let auto = false;
  for (const useAuto of [false, true]) {
    await log(useAuto ? "no uploaded captions, trying YouTube's automatic captions" : `looking for captions (${prefer.join(", ")})`);
    await runYtdlp(subtitleArgs(clean, dir, BASE, prefer, useAuto), 120_000);
    file = chooseSubtitleFile(readdirSync(dir), BASE, prefer);
    if (file) { auto = useAuto; break; }
  }
  if (!file) throw new Error("this video has no captions. Paste the text, or upload a caption or text file instead");

  const language = file.slice(BASE.length + 1).split(".")[0];
  const saved = await saveTranscript(new LocalFiles(dataDir()), reelSlug, readFileSync(path.join(dir, file), "utf8"), { kind: "captions", url: clean, ...(language ? { language } : {}) });
  rmSync(dir, { recursive: true, force: true });
  await log(`transcript saved: ${saved.lines} lines, ${saved.chars} characters (${auto ? "automatic" : "uploaded"} captions, ${language ?? "unknown language"}). Please read it: automatic captions can be wrong, especially in Urdu`);
}
