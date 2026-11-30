import path from "node:path";

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };
const SOUND_CUE = /\[(?:music|applause|laughter|silence|noise|inaudible|singing|cheering|sound)[^\]]*\]/gi;
const MAX_LINE = 160;
const SENTENCE_END = /[.!?۔؟]["')\]]*$/;
const SKIP_BLOCK = /^(WEBVTT|NOTE|STYLE|REGION)\b/;

const decode = (s: string): string => s.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITIES[m] ?? m);
const tidy = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * Turn WebVTT or SRT captions (including YouTube's rolling auto-captions) into plain lines, each said once.
 * Text that is not captions is only tidied. Timings, cue numbers, tags, sound cues and repeated lines are dropped.
 */
export function cleanSubtitles(input: string): string {
  const text = input.replace(/\r\n?/g, "\n");
  if (!text.includes("-->") && !/^\s*WEBVTT/.test(text)) return text.split("\n").map(tidy).filter(Boolean).join("\n");

  const out: string[] = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n");
    if (SKIP_BLOCK.test(lines[0]?.trim() ?? "")) continue;
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at === -1) continue;
    for (const raw of lines.slice(at + 1)) {
      const line = tidy(decode(raw.replace(/<[^>]*>/g, "")).replace(/♪[^♪]*♪/g, " ").replace(/♪/g, " ").replace(SOUND_CUE, " "));
      if (line && line !== out.at(-1)) out.push(line); // auto-captions repeat the previous line in the next cue
    }
  }
  return reflow(out).join("\n");
}

/** Join caption lines back into sentences: a new line after sentence-ending punctuation, or before a line gets too long to read. */
function reflow(lines: readonly string[]): string[] {
  const out: string[] = [];
  let buf = "";
  for (const line of lines) {
    if (buf && buf.length + 1 + line.length > MAX_LINE) { out.push(buf); buf = line; }
    else buf = buf ? `${buf} ${line}` : line;
    if (SENTENCE_END.test(buf) && !/(\.\.\.|…)$/.test(buf)) { out.push(buf); buf = ""; }
  }
  if (buf) out.push(buf);
  return out;
}

/** Caption languages to try, best first, for a reel language. */
export function languagePreference(language: string): string[] {
  return language === "ur" || language === "mixed" ? ["ur", "hi", "en"] : ["en"];
}

/** The caption file of this video in the most preferred language, else any caption file, else null. */
export function chooseSubtitleFile(files: readonly string[], base: string, prefer: readonly string[]): string | null {
  const found = files
    .filter((f) => f.startsWith(`${base}.`) && /\.(vtt|srt)$/i.test(f))
    .map((f) => ({ file: f, lang: (f.slice(base.length + 1).split(".")[0] ?? "").split(/[-_]/)[0]!.toLowerCase() }))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
  for (const want of prefer) {
    const hit = found.find((f) => f.lang === want);
    if (hit) return hit.file;
  }
  return found[0]?.file ?? null;
}

/** yt-dlp options that fetch only captions (never the video). `auto` asks for auto-generated ones instead of uploaded ones. */
export function subtitleArgs(url: string, outDir: string, base: string, langs: readonly string[], auto: boolean): string[] {
  return [
    "--skip-download", auto ? "--write-auto-subs" : "--write-subs",
    "--sub-langs", langs.map((l) => `${l}.*`).join(","), "--sub-format", "vtt",
    "--no-playlist", "--no-warnings", "-o", path.join(outDir, `${base}.%(ext)s`),
    "--", url,
  ];
}
