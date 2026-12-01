import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { safeResolve } from "../lib/security";
import type { ObjectInfo, ObjectStore } from "./types";

/** An ObjectStore backed by a folder. Used to test the sync logic, and as a stand-in "remote" on one machine. */
export class DirStore implements ObjectStore {
  constructor(private readonly root: string) {}

  async list(prefix: string): Promise<ObjectInfo[]> {
    const abs = safeResolve(this.root, prefix);
    if (!existsSync(abs)) return [];
    const base = path.resolve(this.root);
    const out: ObjectInfo[] = [];
    const visit = async (p: string): Promise<void> => {
      const s = await stat(p);
      if (s.isDirectory()) {
        for (const name of await readdir(p)) await visit(path.join(p, name));
      } else {
        out.push({ key: path.relative(base, p).split(path.sep).join("/"), size: s.size, modifiedMs: Math.round(s.mtimeMs) });
      }
    };
    await visit(abs);
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  async download(key: string, destPath: string): Promise<void> {
    const src = safeResolve(this.root, key);
    await mkdir(path.dirname(destPath), { recursive: true });
    await copyFile(src, destPath);
  }

  async upload(key: string, srcPath: string, modifiedMs: number): Promise<void> {
    const dest = safeResolve(this.root, key);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.part`;
    await copyFile(srcPath, tmp);
    await utimes(tmp, modifiedMs / 1000, modifiedMs / 1000);
    await rename(tmp, dest); // appears whole or not at all
  }

  async delete(keys: readonly string[]): Promise<void> {
    const paths = keys.map((k) => safeResolve(this.root, k)); // check every key before removing any
    for (const p of paths) await rm(p, { force: true });
  }

  async read(key: string): Promise<Buffer | null> {
    const p = safeResolve(this.root, key);
    return existsSync(p) ? readFile(p) : null;
  }

  async write(key: string, data: Buffer): Promise<void> {
    const dest = safeResolve(this.root, key);
    await mkdir(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.part`;
    await writeFile(tmp, data);
    await rename(tmp, dest);
  }

  async signedUrl(_key: string, _op: "get" | "put", _ttlSec: number): Promise<string | null> {
    return null;
  }
}
