import { createReadStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { del, get, issueSignedToken, list, presignUrl, put } from "@vercel/blob";
import { assertStoreKey } from "./keys";
import type { ObjectInfo, ObjectStore } from "./types";

export interface BlobPutOptions {
  contentType?: string;
  multipart: boolean;
}

/** The few Vercel Blob calls this store needs. Narrow on purpose: tests use an in-memory fake, production uses the SDK. */
export interface BlobApi {
  list(opts: { prefix: string; cursor?: string }): Promise<{ blobs: { pathname: string; size: number; uploadedAt: Date }[]; cursor?: string; hasMore: boolean }>;
  /** The blob's bytes, or null when it does not exist. */
  getStream(pathname: string): Promise<ReadableStream<Uint8Array> | null>;
  put(pathname: string, body: Readable, opts: BlobPutOptions): Promise<void>;
  /** Delete these blobs (a missing one is not an error). */
  del(pathnames: string[]): Promise<void>;
  /** A time-limited link for the browser to GET or PUT this pathname directly. */
  signedUrl(pathname: string, op: "get" | "put", ttlSec: number, maxBytes?: number): Promise<string>;
}

const DELETE_BATCH = 100;

export interface BlobStoreOptions {
  /** Folder inside the Blob store that holds everything, e.g. "reel-studio/". Hidden from callers. */
  namespace?: string;
  /** Files at least this big go up in parallel parts. */
  multipartFromBytes?: number;
}

const DEFAULT_MULTIPART_FROM = 20 * 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".m4v": "video/x-m4v", ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".aac": "audio/aac",
  ".json": "application/json", ".txt": "text/plain", ".srt": "text/plain", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
};

/**
 * An ObjectStore on Vercel Blob. Blob cannot keep a custom modified time, so a file's modified time here is its upload
 * time. That is enough for the sync: whatever a machine uploads or pulls is never newer than the store's copy, so it is
 * not sent straight back, and a job's later edits are newer, so they are.
 */
export class VercelBlobStore implements ObjectStore {
  private readonly namespace: string;
  private readonly multipartFrom: number;

  constructor(private readonly api: BlobApi, opts: BlobStoreOptions = {}) {
    this.namespace = opts.namespace ?? "";
    this.multipartFrom = opts.multipartFromBytes ?? DEFAULT_MULTIPART_FROM;
  }

  async list(prefix: string): Promise<ObjectInfo[]> {
    assertStoreKey(prefix);
    const exact = !prefix.endsWith("/"); // "characters.json" means that one key, never "characters.json.bak"
    const out: ObjectInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.api.list({ prefix: this.namespace + prefix, ...(cursor ? { cursor } : {}) });
      for (const b of page.blobs) {
        const key = b.pathname.slice(this.namespace.length);
        if (exact && key !== prefix && !key.startsWith(`${prefix}/`)) continue;
        out.push({ key, size: b.size, modifiedMs: b.uploadedAt.getTime() });
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  async download(key: string, destPath: string): Promise<void> {
    assertStoreKey(key);
    const stream = await this.api.getStream(this.namespace + key);
    if (!stream) throw new Error(`not found in the blob store: ${key}`);
    await mkdir(path.dirname(destPath), { recursive: true });
    await pipeline(Readable.fromWeb(stream as import("node:stream/web").ReadableStream), createWriteStream(destPath));
  }

  async upload(key: string, srcPath: string, _modifiedMs: number): Promise<void> {
    assertStoreKey(key);
    const { size } = await stat(srcPath);
    const contentType = CONTENT_TYPES[path.extname(key).toLowerCase()];
    await this.api.put(this.namespace + key, createReadStream(srcPath), {
      ...(contentType ? { contentType } : {}),
      multipart: size >= this.multipartFrom,
    });
  }

  async read(key: string): Promise<Buffer | null> {
    assertStoreKey(key);
    const stream = await this.api.getStream(this.namespace + key);
    if (!stream) return null;
    const chunks: Buffer[] = [];
    for await (const c of Readable.fromWeb(stream as import("node:stream/web").ReadableStream)) chunks.push(Buffer.from(c));
    return Buffer.concat(chunks);
  }

  async write(key: string, data: Buffer, contentType?: string): Promise<void> {
    assertStoreKey(key);
    const ct = contentType ?? CONTENT_TYPES[path.extname(key).toLowerCase()];
    await this.api.put(this.namespace + key, Readable.from([data]), { ...(ct ? { contentType: ct } : {}), multipart: false });
  }

  async signedUrl(key: string, op: "get" | "put", ttlSec: number, maxBytes?: number): Promise<string | null> {
    assertStoreKey(key);
    return this.api.signedUrl(this.namespace + key, op, ttlSec, maxBytes);
  }

  async delete(keys: readonly string[]): Promise<void> {
    keys.forEach(assertStoreKey); // check every key before deleting any
    for (let i = 0; i < keys.length; i += DELETE_BATCH) {
      await this.api.del(keys.slice(i, i + DELETE_BATCH).map((k) => this.namespace + k));
    }
  }
}

/** The real Vercel Blob client. `access` must match how the store was created in Vercel (private is the safe choice). */
export function vercelBlobApi(token: string, access: "private" | "public"): BlobApi {
  return {
    async list({ prefix, cursor }) {
      const r = await list({ token, prefix, ...(cursor ? { cursor } : {}) });
      return { blobs: r.blobs.map((b) => ({ pathname: b.pathname, size: b.size, uploadedAt: b.uploadedAt })), hasMore: r.hasMore, ...(r.cursor ? { cursor: r.cursor } : {}) };
    },
    async getStream(pathname) {
      const r = await get(pathname, { access, token, useCache: false });
      return r && r.statusCode === 200 ? r.stream : null;
    },
    async put(pathname, body, opts) {
      await put(pathname, body, { access, token, allowOverwrite: true, addRandomSuffix: false, multipart: opts.multipart, ...(opts.contentType ? { contentType: opts.contentType } : {}) });
    },
    async del(pathnames) {
      await del(pathnames, { token });
    },
    async signedUrl(pathname, op, ttlSec, maxBytes) {
      const validUntil = Date.now() + ttlSec * 1000;
      const signed = await issueSignedToken({ token, pathname, operations: [op], validUntil, ...(op === "put" && maxBytes ? { maximumSizeInBytes: maxBytes } : {}) });
      const r = await presignUrl(signed, { operation: op, pathname, validUntil, access, ...(op === "put" ? { allowOverwrite: true, addRandomSuffix: false, ...(maxBytes ? { maximumSizeInBytes: maxBytes } : {}) } : {}) } as Parameters<typeof presignUrl>[1]);
      return r.presignedUrl;
    },
  };
}
