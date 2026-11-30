import type { Timeline } from "../schemas";

type Piece = Timeline["pieces"][number];
export type Quality = "final" | "preview";

const SIZE: Record<Quality, [number, number]> = { final: [1080, 1920], preview: [540, 960] };
const FPS = 30;
const FADE_IN = 0.3;
const FADE_OUT = 0.5;
const HOLD_BACK = 0.04; // a frame or so before the end, so the held frame really exists
/** Gold captions, bottom centre. FontSize is relative to libass's 288 px script height, as in reelgen.py. */
export const CAPTION_STYLE =
  `FontName=${process.env.CAPTION_FONT ?? "Helvetica Neue"},Bold=1,FontSize=11,PrimaryColour=&H003DC8FF,OutlineColour=&H90000000,BorderStyle=1,Outline=1.6,Shadow=1.2,Alignment=2,MarginL=40,MarginR=40,MarginV=45`;

const n = (x: number) => String(Math.round(x * 1000) / 1000);

export function srtTime(t: number): string {
  const ms = Math.round(t * 1000);
  const p = (v: number, w = 2) => String(v).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

export function captionsToSrt(captions: Timeline["captions"]): string {
  return captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n");
}

const length = (p: Piece) => (p.kind === "clip" ? (p.srcEnd - p.srcStart) / p.speed : p.srcEnd - p.srcStart);

/** Which moment of the clip a silent piece freezes: the last frame of the clip that just played, else its first frame. */
export function freezeTime(t: Timeline, piece: Piece): number {
  const i = t.pieces.indexOf(piece);
  const prev = t.pieces.slice(0, i).reverse().find((p) => p.kind === "clip" && p.clipSlot === piece.clipSlot);
  if (prev && Math.abs(prev.at + length(prev) - piece.at) < 0.05) return Math.max(prev.srcStart, prev.srcEnd - HOLD_BACK);
  const next = t.pieces.slice(i + 1).find((p) => p.kind === "clip" && p.clipSlot === piece.clipSlot);
  return next?.srcStart ?? 0;
}

/**
 * Turn a timeline into an ffmpeg filter graph: every piece becomes exactly its length of video and audio,
 * then they are joined, captioned, faded and levelled. `clipFiles` maps slot -> file path.
 */
export interface MusicOption { file: string; volume?: number }
const MUSIC_MIN = 0.02;
const MUSIC_MAX = 0.6;
const MUSIC_DEFAULT = 0.2;

export function buildGraph(
  t: Timeline,
  clipFiles: Record<string, string>,
  quality: Quality,
  subtitlesFile?: string,
  music?: MusicOption,
): { inputs: string[]; filter: string; durationSec: number; musicIndex?: number } {
  const [w, h] = SIZE[quality];
  const fit = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,format=yuv420p`;
  const inputs: string[] = [];
  const parts: string[] = [];
  let total = 0;
  let acc = 0; // cumulative length in seconds
  let accFrames = 0; // cumulative frames, rounded once per boundary so rounding never builds up

  t.pieces.forEach((p, i) => {
    const file = clipFiles[p.clipSlot ?? ""];
    if (!file) throw new Error(`no file for clip slot ${p.clipSlot ?? "(none)"} (piece ${p.id})`);
    inputs.push(file);
    acc += length(p);
    const frames = Math.max(1, Math.round(acc * FPS) - accFrames);
    accFrames += frames;
    const d = frames / FPS; // exact whole frames: audio and video of every piece have the same length
    if (p.kind === "clip") {
      const tempo = p.speed === 1 ? "" : `,atempo=${n(p.speed)}`;
      const pts = p.speed === 1 ? "PTS-STARTPTS" : `(PTS-STARTPTS)/${n(p.speed)}`;
      parts.push(
        `[${i}:v]trim=start=${n(p.srcStart)}:end=${n(p.srcEnd)},setpts=${pts},fps=${FPS},tpad=stop_mode=clone:stop_duration=0.5,trim=end_frame=${frames},setpts=PTS-STARTPTS,${fit}[v${i}]`,
        `[${i}:a]atrim=start=${n(p.srcStart)}:end=${n(p.srcEnd)},asetpts=PTS-STARTPTS${tempo},aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${n(d)},asetpts=PTS-STARTPTS[a${i}]`,
      );
    } else {
      const at = freezeTime(t, p);
      parts.push(
        `[${i}:v]trim=start=${n(at)}:duration=0.1,setpts=PTS-STARTPTS,fps=${FPS},tpad=stop_mode=clone:stop_duration=${n(d)},trim=end_frame=${frames},setpts=PTS-STARTPTS,${fit}[v${i}]`,
        `anullsrc=r=48000:cl=stereo,atrim=0:${n(d)},asetpts=PTS-STARTPTS[a${i}]`,
      );
    }
    total = accFrames / FPS;
  });

  const join = t.pieces.map((_, i) => `[v${i}][a${i}]`).join("");
  parts.push(`${join}concat=n=${t.pieces.length}:v=1:a=1[vc][ac]`);
  const subs = subtitlesFile && t.captions.length ? `subtitles=${subtitlesFile}:force_style='${CAPTION_STYLE}',` : "";
  parts.push(`[vc]${subs}fade=t=in:st=0:d=${FADE_IN},fade=t=out:st=${n(Math.max(0, total - FADE_OUT))}:d=${FADE_OUT}[v]`);
  if (!music) {
    parts.push(`[ac]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]`);
    return { inputs, filter: parts.join(";"), durationSec: total };
  }
  // Background music: looped, quiet, faded, and pushed down further (ducked) whenever the speech is there.
  const musicIndex = inputs.length;
  inputs.push(music.file);
  const vol = Math.min(MUSIC_MAX, Math.max(MUSIC_MIN, music.volume ?? MUSIC_DEFAULT));
  parts.push(
    `[ac]asplit=2[sp][sc]`,
    `[${musicIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${n(vol)},afade=t=in:st=0:d=1.5,atrim=0:${n(total)},afade=t=out:st=${n(Math.max(0, total - 2))}:d=2,asetpts=PTS-STARTPTS[mu]`,
    `[mu][sc]sidechaincompress=threshold=0.02:ratio=10:attack=30:release=500[duck]`,
    `[sp][duck]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]`,
  );
  return { inputs, filter: parts.join(";"), durationSec: total, musicIndex };
}
