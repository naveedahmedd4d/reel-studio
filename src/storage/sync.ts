import { mkdir, rename, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { safeResolve } from "../lib/security";
import { DirStore } from "./dir-store";
import type { ObjectStore } from "./types";

/** Modified times closer than this count as equal (different machines and file systems round differently). */
const TOLERANCE_MS = 2000;
const PART = ".part";

export interface SyncResult {
  /** Files found at the source. */
  files: number;
  /** Files actually copied. */
  transferred: number;
  /** Bytes copied. */
  bytes: number;
}

async function localInfo(file: string): Promise<{ size: number; modifiedMs: number } | null> {
  try {
    const s = await stat(file);
    return { size: s.size, modifiedMs: Math.round(s.mtimeMs) };
  } catch {
    return null;
  }
}

/**
 * Copy what is under `prefix` in the store into `localRoot`, like a one-way rsync: only missing, resized or newer
 * files move, and nothing local is ever deleted. A failed download leaves no half-written file behind.
 */
export async function pullPrefix(store: ObjectStore, localRoot: string, prefix: string): Promise<SyncResult> {
  const result: SyncResult = { files: 0, transferred: 0, bytes: 0 };
  for (const obj of await store.list(prefix)) {
    result.files += 1;
    const dest = safeResolve(localRoot, obj.key);
    const have = await localInfo(dest);
    const upToDate = have && have.size === obj.size && obj.modifiedMs - have.modifiedMs <= TOLERANCE_MS;
    if (upToDate) continue;
    const tmp = `${dest}${PART}`;
    await mkdir(path.dirname(dest), { recursive: true });
    try {
      await store.download(obj.key, tmp);
      await utimes(tmp, obj.modifiedMs / 1000, obj.modifiedMs / 1000);
      await rename(tmp, dest);
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }
    result.transferred += 1;
    result.bytes += obj.size;
  }
  return result;
}

/**
 * Copy what is under `prefix` in `localRoot` up to the store: only new, resized or newer files move, and nothing in
 * the store is ever deleted. Right after a pull it moves nothing.
 */
export async function pushPrefix(store: ObjectStore, localRoot: string, prefix: string): Promise<SyncResult> {
  const result: SyncResult = { files: 0, transferred: 0, bytes: 0 };
  const local = (await new DirStore(localRoot).list(prefix)).filter((o) => !o.key.endsWith(PART));
  const remote = new Map((await store.list(prefix)).map((o) => [o.key, o]));
  for (const obj of local) {
    result.files += 1;
    const there = remote.get(obj.key);
    const upToDate = there && there.size === obj.size && obj.modifiedMs - there.modifiedMs <= TOLERANCE_MS;
    if (upToDate) continue;
    await store.upload(obj.key, path.join(localRoot, obj.key), obj.modifiedMs);
    result.transferred += 1;
    result.bytes += obj.size;
  }
  return result;
}
