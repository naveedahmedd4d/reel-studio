import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { safeResolve } from "../lib/security";
import { storeFromEnv } from "../storage";
import { assertStoreKey } from "../storage/keys";
import type { ObjectInfo, ObjectStore } from "../storage/types";

/**
 * Where the web app keeps reel files. Keys are relative to DATA_DIR with forward slashes (same as the storage module).
 *   local: this machine's DATA_DIR (the default; unchanged behaviour)
 *   store: the shared object store (Vercel Blob), because a Vercel server has no durable disk
 */
export interface Files {
  readonly mode: "local" | "store";
  readBytes(key: string): Promise<Buffer | null>;
  readText(key: string): Promise<string | null>;
  writeBytes(key: string, data: Buffer, contentType?: string): Promise<void>;
  writeText(key: string, text: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** Every file under the prefix (recursive, sorted by key). A prefix ending in "/" is a folder. */
  list(prefix: string): Promise<ObjectInfo[]>;
  remove(keys: readonly string[]): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
  /** A short-lived link the browser can use directly, or null when this setup serves files itself. */
  signedUrl(key: string, op: "get" | "put", ttlSec: number, maxBytes?: number): Promise<string | null>;
}

export class LocalFiles implements Files {
  readonly mode = "local" as const;
  constructor(private readonly root: string) {
    if (!root) throw new Error("DATA_DIR is not configured");
  }

  async readBytes(key: string): Promise<Buffer | null> {
    const p = safeResolve(this.root, key);
    return existsSync(p) ? readFile(p) : null;
  }
  async readText(key: string): Promise<string | null> {
    return (await this.readBytes(key))?.toString("utf8") ?? null;
  }
  async writeBytes(key: string, data: Buffer): Promise<void> {
    const dest = safeResolve(this.root, key);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.part`;
    await writeFile(tmp, data);
    await rename(tmp, dest);
  }
  async writeText(key: string, text: string): Promise<void> {
    await this.writeBytes(key, Buffer.from(text, "utf8"));
  }
  async exists(key: string): Promise<boolean> {
    return existsSync(safeResolve(this.root, key));
  }
  async list(prefix: string): Promise<ObjectInfo[]> {
    const abs = safeResolve(this.root, prefix);
    if (!existsSync(abs)) return [];
    const base = path.resolve(this.root);
    const out: ObjectInfo[] = [];
    const visit = async (p: string): Promise<void> => {
      const s = await stat(p);
      if (s.isDirectory()) for (const name of await readdir(p)) await visit(path.join(p, name));
      else out.push({ key: path.relative(base, p).split(path.sep).join("/"), size: s.size, modifiedMs: Math.round(s.mtimeMs) });
    };
    await visit(abs);
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
  async remove(keys: readonly string[]): Promise<void> {
    const paths = keys.map((k) => safeResolve(this.root, k));
    for (const p of paths) await rm(p, { force: true });
  }
  async removePrefix(prefix: string): Promise<void> {
    await rm(safeResolve(this.root, prefix), { recursive: true, force: true });
  }
  async signedUrl(): Promise<string | null> {
    return null;
  }
}

export class StoreFiles implements Files {
  readonly mode = "store" as const;
  constructor(private readonly store: ObjectStore) {}

  readBytes(key: string): Promise<Buffer | null> {
    return this.store.read(assertStoreKey(key));
  }
  async readText(key: string): Promise<string | null> {
    return (await this.readBytes(key))?.toString("utf8") ?? null;
  }
  async writeBytes(key: string, data: Buffer, contentType?: string): Promise<void> {
    await this.store.write(assertStoreKey(key), data, contentType);
  }
  async writeText(key: string, text: string): Promise<void> {
    await this.writeBytes(key, Buffer.from(text, "utf8"));
  }
  async exists(key: string): Promise<boolean> {
    assertStoreKey(key);
    return (await this.store.list(key)).some((o) => o.key === key);
  }
  list(prefix: string): Promise<ObjectInfo[]> {
    return this.store.list(assertStoreKey(prefix));
  }
  async remove(keys: readonly string[]): Promise<void> {
    await this.store.delete(keys);
  }
  async removePrefix(prefix: string): Promise<void> {
    const keys = (await this.list(prefix)).map((o) => o.key);
    if (keys.length) await this.store.delete(keys);
  }
  signedUrl(key: string, op: "get" | "put", ttlSec: number, maxBytes?: number): Promise<string | null> {
    return this.store.signedUrl(assertStoreKey(key), op, ttlSec, maxBytes);
  }
}

/** FILES_MODE unset or "local" -> DATA_DIR on disk. FILES_MODE=store -> the object store chosen by STORAGE_DRIVER. */
export function filesFromEnv(env: Record<string, string | undefined>, dataDir: string): Files {
  const mode = (env.FILES_MODE ?? "").trim();
  if (!mode || mode === "local") return new LocalFiles(dataDir);
  if (mode !== "store") throw new Error(`FILES_MODE must be 'local' or 'store' (got '${mode}')`);
  const store = storeFromEnv(env);
  if (!store) throw new Error("FILES_MODE=store needs STORAGE_DRIVER=blob (or dir) so there is a store to use");
  return new StoreFiles(store);
}

let cached: Files | undefined;
/** The web app's files, chosen from the environment once. */
export function files(): Files {
  cached ??= filesFromEnv(process.env, process.env.DATA_DIR ?? "");
  return cached;
}
