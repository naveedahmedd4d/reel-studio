import { FORMATS, scriptSchema, type Script, type VideoFormat } from "../schemas";

/** One problem in a hand-written script, with the line it is on (1-based). */
export interface ManualScriptIssue {
  line: number;
  message: string;
}

/** Thrown with every problem found, so the author can fix them in one go. */
export class ManualScriptError extends Error {
  constructor(readonly issues: ManualScriptIssue[]) {
    super(issues.map((i) => `line ${i.line}: ${i.message}`).join("; "));
    this.name = "ManualScriptError";
  }
}

export interface ManualScriptContext {
  /** Known characters (from characters.json): name -> optional photo path, used as the clip reference. */
  characters: Record<string, { image?: string | undefined }>;
  /** Used when the text has no `title:` line. */
  title: string;
}

export const MANUAL_SCRIPT_MAX_CHARS = 20_000;
export const MANUAL_SCRIPT_MAX_LINES = 200;

/** Shown in the editor and covered by a test, so it can never drift from what the parser accepts. */
export const MANUAL_SCRIPT_EXAMPLE = `# Lines starting with # are notes. Blank lines are fine.
title: The Deadline
language: mixed        # ur, en or mixed (optional: worked out from your lines if left out)

[gendu] (leans toward the camera with a huge grin)
en: Guys, I have a genius idea. We launch the app tomorrow!

[junaid] (double-take, then a facepalm)
ur: کل؟ ہم نے تو ابھی لاگ اِن کا بگ بھی ٹھیک نہیں کیا!
roman: Kal? Humne toh abhi login ka bug bhi theek nahi kiya!
en: Tomorrow? We have not even fixed the login bug!
`;

const HEADER = /^\[([^\]]+)\]\s*(?:\((.*)\))?\s*$/;
const FIELD = /^(en|ur|roman|motion|image)\s*:\s*(.*)$/i;
const META = /^(title|language|format)\s*:\s*(.*)$/i;

interface Block {
  line: number;
  name: string;
  fields: Partial<Record<"en" | "ur" | "roman" | "motion" | "image", string>>;
  flagged?: boolean;
}

/**
 * Parse a hand-written script into the same Script a writer model produces, one clip per spoken line.
 * Format: optional `title:` and `language:` lines, then blocks that start with `[character]` (optionally
 * followed by `(what they do)`) and continue with `en:`, `ur:`, `roman:` and `motion:` lines.
 * Throws ManualScriptError listing every problem with its line number.
 */
export function parseManualScript(text: string, ctx: ManualScriptContext): Script {
  if (text.length > MANUAL_SCRIPT_MAX_CHARS) throw new Error(`the script is too long (over ${MANUAL_SCRIPT_MAX_CHARS} characters)`);
  const issues: ManualScriptIssue[] = [];
  const bad = (line: number, message: string) => issues.push({ line, message });
  const everyone = [...new Set([...Object.keys(ctx.characters), "narrator"])]; // the narrator is a voice, not a character photo
  const known = new Map(everyone.map((n) => [n.toLowerCase(), n]));
  const names = everyone.join(", ");

  let title = "";
  let declared: "ur" | "en" | "mixed" | null = null;
  let shape: VideoFormat | null = null;
  const blocks: Block[] = [];
  let current: Block | null = null;
  let lastField: keyof Block["fields"] | null = null;
  let firstContent = 0;

  text.split(/\r?\n/).forEach((raw, i) => {
    const n = i + 1;
    const lineText = raw.replace(/\s+$/, "");
    const trimmed = lineText.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    firstContent ||= n;

    const meta = !current && META.exec(trimmed);
    if (meta) {
      const value = (meta[2] ?? "").replace(/\s+#.*$/, "").trim();
      const key = meta[1]!.toLowerCase();
      if (key === "title") title = value;
      else if (key === "format") {
        const f = FORMATS.find((x) => x === value);
        if (f) shape = f; else bad(n, `format must be ${FORMATS.join(" or ")}`);
      } else if (value === "ur" || value === "en" || value === "mixed") declared = value;
      else bad(n, "language must be ur, en or mixed");
      return;
    }
    const header = HEADER.exec(trimmed);
    if (header) {
      const typed = header[1]!.trim();
      const real = known.get(typed.toLowerCase());
      if (!real) bad(n, `unknown character '${typed}' (known: ${names || "none"})`);
      current = { line: n, name: real ?? typed, fields: header[2]?.trim() ? { motion: header[2].trim() } : {} };
      blocks.push(current);
      lastField = null;
      return;
    }
    const field = FIELD.exec(trimmed);
    if (field) {
      if (!current) return bad(n, "text before any [speaker] line");
      const key = field[1]!.toLowerCase() as keyof Block["fields"];
      const value = (field[2] ?? "").trim();
      if (!value) {
        current.flagged = true; // already reported; do not also say the whole block has no text
        return bad(n, `${key}: is empty`);
      }
      current.fields[key] = value;
      lastField = key;
      return;
    }
    if (/^\s/.test(lineText) && current && lastField) {
      current.fields[lastField] = `${current.fields[lastField]} ${trimmed}`;
      return;
    }
    if (!current && !/^\[|:/.test(trimmed)) return bad(n, "text before any [speaker] line");
    bad(n, `I did not understand this line: "${trimmed.slice(0, 40)}"`);
  });

  if (blocks.length === 0 && issues.length === 0) bad(firstContent || 1, "the script has no lines yet");
  if (blocks.length > MANUAL_SCRIPT_MAX_LINES) throw new Error(`too many lines (over ${MANUAL_SCRIPT_MAX_LINES})`);
  for (const b of blocks) {
    const { en, ur, roman } = b.fields;
    if (b.flagged) continue;
    if (!en && !ur && !roman) bad(b.line, `[${b.name}] has no text (add an en:, ur: or roman: line)`);
    else if (ur && !roman) bad(b.line, `[${b.name}] has Urdu but no roman: line (captions use Roman Urdu)`);
  }
  if (issues.length) throw new ManualScriptError(issues.sort((a, b) => a.line - b.line));

  const lines = blocks.map((b, i) => {
    const { en, ur, roman, motion } = b.fields;
    return {
      id: `L${i + 1}`,
      character: b.name,
      language: ur || roman ? ("ur" as const) : ("en" as const),
      text: { ...(en ? { en } : {}), ...(ur ? { ur } : {}), ...(roman ? { roman } : {}) },
      motion: motion ?? "",
    };
  });
  const speakers = [...new Set(lines.map((l) => l.character))];
  const language = declared ?? (lines.every((l) => l.language === "en") ? "en" : lines.every((l) => l.language === "ur") ? "ur" : "mixed");
  const script = {
    schema: 1 as const,
    title: title || ctx.title,
    language,
    ...(shape ? { format: shape } : {}),
    characters: speakers,
    lines,
    clips: lines.map((l, i) => {
      const image = ctx.characters[l.character]?.image;
      const imagePrompt = blocks[i]?.fields.image;
      return { slot: `G${i + 1}`, lineIds: [l.id], ...(imagePrompt ? { imagePrompt } : {}), references: image ? [{ character: l.character, image }] : [] };
    }),
  };
  const checked = scriptSchema.safeParse(script);
  if (!checked.success) throw new ManualScriptError(checked.error.issues.map((x) => ({ line: 1, message: x.message })));
  return checked.data;
}

const flat = (s: string): string => s.replace(/\s*\n\s*/g, " ").trim();

/** Write a script as editable text in the same format `parseManualScript` reads. */
export function formatManualScript(script: Script): string {
  const out = [`title: ${flat(script.title)}`, `language: ${script.language}`, ...(script.format ? [`format: ${script.format}`] : []), ""];
  for (const l of script.lines) {
    out.push(l.motion ? `[${l.character}] (${flat(l.motion)})` : `[${l.character}]`);
    if (l.text.ur) out.push(`ur: ${flat(l.text.ur)}`);
    if (l.text.roman) out.push(`roman: ${flat(l.text.roman)}`);
    if (l.text.en) out.push(`en: ${flat(l.text.en)}`);
    const picture = script.clips.find((c) => c.lineIds[0] === l.id)?.imagePrompt;
    if (picture) out.push(`image: ${flat(picture)}`);
    out.push("");
  }
  return out.join("\n");
}
