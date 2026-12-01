/** A file the user picked, as the browser describes it. */
export interface PickedFile {
  name: string;
  /** When the file was last changed (milliseconds): for downloads, the order the clips were made in. */
  lastModified: number;
}

export type AssignedBy = "name" | "order" | "manual" | "none";
export interface Assignment {
  file: PickedFile;
  slot: string | null;
  why: AssignedBy;
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i;
const withPrefix = /^(?:g|scene|clip|shot)[\s_-]*0*(\d{1,3})(?!\d)/i;
const onlyNumber = /^0*(\d{1,3})$/;

/**
 * The scene a file name says it is: `G3`, `scene03`, `clip_2 final`, or just `04`. Stricter than the server's matcher on purpose:
 * a downloaded file such as `2f1c9a7e.mp4` must not be taken for scene 2 because it starts with a digit.
 */
export function strictSlot(fileName: string): string | null {
  const base = fileName.replace(/\.[^.]+$/, "");
  const m = withPrefix.exec(base) ?? onlyNumber.exec(base);
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? `G${n}` : null;
}

/** The name to upload under, so the server's own matching always recognises it: `G3.mp4`. */
export function uploadName(slot: string, fileName: string): string {
  const ext = VIDEO_EXT.test(fileName) ? fileName.slice(fileName.lastIndexOf(".")).toLowerCase() : ".mp4";
  return `${slot}${ext}`;
}

const slotNumber = (s: string): number => Number(s.slice(1));
const bySlot = (a: string, b: string): number => slotNumber(a) - slotNumber(b);
const inMakingOrder = (a: PickedFile, b: PickedFile): number => a.lastModified - b.lastModified || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * Decide which clip belongs to which scene. Files whose names say the scene keep it (the newest wins if two do). The rest fill
 * the scenes still without a clip, in the order they were made. A scene that already has a clip is only replaced by a file named for it.
 * The result is in the order the files were given.
 */
export function autoAssign(files: readonly PickedFile[], slots: readonly string[], ready: readonly string[]): Assignment[] {
  const out: Assignment[] = files.map((file) => ({ file, slot: null, why: "none" }));
  const wanted = new Map<string, number[]>();
  files.forEach((file, i) => {
    const s = strictSlot(file.name);
    if (s && slots.includes(s)) wanted.set(s, [...(wanted.get(s) ?? []), i]);
  });
  const taken = new Set<string>();
  for (const [slot, idx] of wanted) {
    const winner = [...idx].sort((a, b) => inMakingOrder(files[b]!, files[a]!))[0]!; // newest first
    out[winner] = { file: files[winner]!, slot, why: "name" };
    taken.add(slot);
  }
  const free = slots.filter((s) => !taken.has(s) && !ready.includes(s)).sort(bySlot);
  const rest = out.map((a, i) => ({ a, i })).filter(({ a }) => a.slot === null).sort((x, y) => inMakingOrder(x.a.file, y.a.file));
  rest.forEach(({ i }, n) => {
    const slot = free[n];
    if (slot) out[i] = { file: files[i]!, slot, why: "order" };
  });
  return out;
}

/** Move one file to a scene (or clear it with null). A scene belongs to one file, so whoever had it loses it. Returns a new list. */
export function reassign(list: readonly Assignment[], index: number, slot: string | null): Assignment[] {
  if (index < 0 || index >= list.length) return [...list];
  return list.map((a, i) => {
    if (i === index) return slot ? { file: a.file, slot, why: "manual" as const } : { file: a.file, slot: null, why: "none" as const };
    return slot && a.slot === slot ? { file: a.file, slot: null, why: "none" as const } : a;
  });
}

/** What to upload: each assigned file with the name it will be uploaded under. */
export function uploadPlan(list: readonly Assignment[]): { file: PickedFile; name: string }[] {
  return list.flatMap((a) => (a.slot ? [{ file: a.file, name: uploadName(a.slot, a.file.name) }] : []));
}

/** Why some files have no scene, in plain words, or null when every file has one. */
export function explainUnassigned(list: readonly Assignment[], slots: readonly string[], ready: readonly string[]): string | null {
  const left = list.filter((a) => !a.slot).length;
  if (left === 0) return null;
  const hasEmptyScene = slots.some((slot) => !ready.includes(slot)); // a scene that had no clip before these files
  const files = `${left} ${left === 1 ? "file" : "files"}`;
  return hasEmptyScene
    ? `${files} ${left === 1 ? "has" : "have"} no scene because there are more files than empty scenes. Choose a scene for ${left === 1 ? "it" : "each"}, or skip ${left === 1 ? "it" : "them"}.`
    : `Every scene already has a clip, so ${files} ${left === 1 ? "was" : "were"} left out. To replace a clip, choose a scene for the file in the list.`;
}

const IMAGE_EXT = /\.(jpg|jpeg|png|webp)$/i;

/** A picture a scene can use (what image tools give you and the page can show). */
export const isImageFile = (fileName: string): boolean => IMAGE_EXT.test(fileName);

/** The name to upload a scene picture under: `G3.png`. Anything that is not a usable picture type is called .jpg. */
export function imageUploadName(slot: string, fileName: string): string {
  const ext = IMAGE_EXT.test(fileName) ? fileName.slice(fileName.lastIndexOf(".")).toLowerCase() : ".jpg";
  return `${slot}${ext}`;
}
