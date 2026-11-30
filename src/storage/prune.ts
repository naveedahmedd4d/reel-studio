import { assertStoreKey } from "./keys";
import type { ObjectInfo } from "./types";

/**
 * Only one reel folder (`projects/<slug>/`) or one exact file inside a folder may be deleted. Anything shallower
 * (`projects/`, `audio/`, `characters.json`, an empty prefix) could wipe many reels at once, so it is refused.
 */
export function assertDeletablePrefix(prefix: string): void {
  assertStoreKey(prefix);
  const depth = prefix.split("/").filter(Boolean).length;
  if (depth < 2) throw new Error(`refusing to delete '${prefix}': name one reel folder, such as projects/<slug>/`);
}

export interface DeletePlan {
  /** Files that would be deleted. */
  remove: ObjectInfo[];
  /** Files under the prefix that stay because of a keep entry. */
  kept: ObjectInfo[];
  removeBytes: number;
}

const inScope = (key: string, prefix: string): boolean => (prefix.endsWith("/") ? key.startsWith(prefix) : key === prefix);

function keepMatcher(prefix: string, entries: readonly string[]): (key: string) => boolean {
  const bases = entries.map((e) => {
    if (!e || e.startsWith("/") || e.includes("\\") || e.split("/").includes("..")) throw new Error(`invalid keep entry: ${JSON.stringify(e)} (use a path inside the prefix, like renders/)`);
    return prefix + e.replace(/\/+$/, "");
  });
  return (key) => bases.some((b) => key === b || key.startsWith(`${b}/`));
}

/** Decide what a delete would remove. Pure: it lists nothing and deletes nothing. */
export function planDelete(objects: readonly ObjectInfo[], prefix: string, keep: readonly string[]): DeletePlan {
  assertDeletablePrefix(prefix);
  const isKept = keepMatcher(prefix, keep);
  const scoped = objects.filter((o) => inScope(o.key, prefix));
  const remove = scoped.filter((o) => !isKept(o.key));
  return { remove, kept: scoped.filter((o) => isKept(o.key)), removeBytes: remove.reduce((s, o) => s + o.size, 0) };
}
