/**
 * One stored file. `modifiedMs` is the file's modified time where the backend can keep one (a folder can), otherwise its
 * upload time (Vercel Blob). The sync only relies on "never newer than the store's copy after a push or pull".
 */
export interface ObjectInfo {
  key: string;
  size: number;
  modifiedMs: number;
}

/**
 * Where reel files live when they are not on this machine's disk (a folder, then R2 / Blob / S3).
 * Keys are relative to DATA_DIR with forward slashes, e.g. `projects/office-skit/clips/G1.mp4`.
 * Backends must reject absolute keys and `..`.
 */
export interface ObjectStore {
  /** Every key under `prefix` (recursive, sorted). A prefix that is one exact key lists just that key. Empty when nothing matches. */
  list(prefix: string): Promise<ObjectInfo[]>;
  /** Copy the stored object to a local file path. */
  download(key: string, destPath: string): Promise<void>;
  /** Copy a local file into the store. Backends that can keep a modified time record `modifiedMs`; others use the upload time. */
  upload(key: string, srcPath: string, modifiedMs: number): Promise<void>;
  /** Remove these keys. A key that is already gone is not an error. Sync never calls this; only the delete command does. */
  delete(keys: readonly string[]): Promise<void>;
  /** A small object's bytes, or null when it does not exist. */
  read(key: string): Promise<Buffer | null>;
  /** Write bytes (JSON, text, images). Overwrites. */
  write(key: string, data: Buffer, contentType?: string): Promise<void>;
  /** A time-limited link the browser can use to GET or PUT this key directly, or null when the backend cannot make one. */
  signedUrl(key: string, op: "get" | "put", ttlSec: number, maxBytes?: number): Promise<string | null>;
}
