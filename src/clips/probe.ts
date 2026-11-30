import { aspectOf } from "../format";
import type { VideoFormat } from "../schemas";

export interface Probe { width: number; height: number; durationSec: number; hasAudio: boolean }

/** `G1.mp4`, `scene03.mp4`, `Scene 7 final.mp4`, `clip_2.mp4`, `04.mp4` -> `G1`, `G3`, `G7`, `G2`, `G4`. */
export function matchSlot(filename: string): string | null {
  const base = filename.replace(/\.[^.]+$/, "");
  const m = /^(?:g|scene|clip|shot)?[\s_-]*0*(\d{1,3})(?!\d)/i.exec(base);
  if (!m || (!/^\d/.test(base) && !/^(g|scene|clip|shot)/i.test(base))) return null;
  return Number(m[1]) > 0 ? `G${Number(m[1])}` : null;
}

/** Read size, duration and audio presence from `ffmpeg -i` output. */
export function parseProbe(stderr: string): Probe {
  const size = /Video:.*?,\s*(\d{2,5})x(\d{2,5})/.exec(stderr);
  const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr);
  if (!size || !dur) throw new Error("not a readable video file");
  return {
    width: Number(size[1]),
    height: Number(size[2]),
    durationSec: Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]),
    hasAudio: /Stream #\S+.*Audio:/.test(stderr),
  };
}

/** Problems worth showing the user before aligning. Codes are stable, the UI words them. */
export function clipWarnings(p: Probe, chunks: [number, number][], format?: VideoFormat): string[] {
  const w: string[] = [];
  if (Math.abs(p.width / p.height / aspectOf(format) - 1) > 0.05) w.push("wrong_shape");
  if (!p.hasAudio) w.push("no_audio");
  else if (chunks.length === 0) w.push("no_speech");
  if (p.durationSec < 1) w.push("too_short");
  return w;
}
