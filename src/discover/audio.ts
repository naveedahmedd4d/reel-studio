import { existsSync } from "node:fs";
import path from "node:path";

export type AudioFormat = "mp3" | "m4a";

/** Where saved voices live, inside the data folder. */
export const AUDIO_DIR = "audio";

/** A file-name-safe version of a video id (ids can hold characters that do not belong in a file name). */
export const safeId = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60) || "video";

/** `youtube-AbC123`: the same video always gets the same name, so saving twice does not make duplicates. */
export const audioBase = (platform: string, videoId: string): string => `${platform.replace(/[^a-z]/g, "") || "video"}-${safeId(videoId)}`;

export const audioKey = (platform: string, videoId: string, format: AudioFormat): string => `${AUDIO_DIR}/${audioBase(platform, videoId)}.${format}`;

/** The key of the voice already saved for this video (mp3 preferred), or null. */
export function savedAudioKey(dataDir: string, platform: string, videoId: string, exists: (p: string) => boolean = existsSync): string | null {
  for (const format of ["mp3", "m4a"] as const) {
    const key = audioKey(platform, videoId, format);
    if (exists(path.join(dataDir, key))) return key;
  }
  return null;
}

/**
 * yt-dlp options that save only the voice. MP3 (a normal speech quality, about 130 kbps) needs ffmpeg to convert;
 * without ffmpeg it saves the original M4A audio instead, which needs nothing extra. Never a whole playlist.
 */
export function audioArgs(url: string, outDir: string, base: string, format: AudioFormat): string[] {
  const common = ["--no-playlist", "--no-warnings", "--max-filesize", "500M", "-o", path.join(outDir, `${base}.%(ext)s`)];
  const pick = format === "mp3"
    ? ["-x", "--audio-format", "mp3", "--audio-quality", "5"]
    : ["-f", "bestaudio[ext=m4a]/bestaudio"];
  return [...common, ...pick, url];
}

/** Only real web links can be downloaded (never file paths or other schemes). */
export const isDownloadableUrl = (url: string | null | undefined): url is string => {
  try { return !!url && /^https?:$/.test(new URL(url).protocol); } catch { return false; }
};
