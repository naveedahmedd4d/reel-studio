/** One stored file. `modifiedMs` is the file's own modified time (not the upload time), so both sides compare like with like. */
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
  /** Copy a local file into the store and record `modifiedMs` as its modified time. */
  upload(key: string, srcPath: string, modifiedMs: number): Promise<void>;
}
