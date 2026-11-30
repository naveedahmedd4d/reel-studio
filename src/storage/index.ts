import { VercelBlobStore, vercelBlobApi } from "./blob-store";
import { DirStore } from "./dir-store";
import type { ObjectStore } from "./types";

export type { ObjectInfo, ObjectStore } from "./types";
export { DirStore } from "./dir-store";
export { VercelBlobStore, vercelBlobApi, type BlobApi } from "./blob-store";
export { pullPrefix, pushPrefix, type SyncResult } from "./sync";
export { syncPlan, type SyncPlan } from "./plan";
export { assertDeletablePrefix, planDelete, type DeletePlan } from "./prune";
export { withJobSync } from "./job-sync";

/**
 * Pick the store from the environment.
 *   STORAGE_DRIVER unset or "local"  -> null: files stay in DATA_DIR on this machine (the Mac default)
 *   STORAGE_DRIVER=dir + STORAGE_DIR -> a folder acting as the shared store (testing, or a mounted drive)
 *   STORAGE_DRIVER=blob              -> Vercel Blob: BLOB_READ_WRITE_TOKEN, BLOB_ACCESS (private by default), BLOB_PREFIX (optional)
 * Any other driver fails loudly rather than quietly using local disk.
 */
export function storeFromEnv(env: Record<string, string | undefined>): ObjectStore | null {
  const driver = (env.STORAGE_DRIVER ?? "").trim();
  if (!driver || driver === "local") return null;
  if (driver === "dir") {
    const dir = (env.STORAGE_DIR ?? "").trim();
    if (!dir) throw new Error("STORAGE_DRIVER=dir needs STORAGE_DIR (the folder to use as the store)");
    return new DirStore(dir);
  }
  if (driver === "blob") {
    const token = (env.BLOB_READ_WRITE_TOKEN ?? "").trim();
    if (!token) throw new Error("STORAGE_DRIVER=blob needs BLOB_READ_WRITE_TOKEN (from your Vercel Blob store)");
    const access = (env.BLOB_ACCESS ?? "private").trim();
    if (access !== "private" && access !== "public") throw new Error("BLOB_ACCESS must be 'private' or 'public' (it must match how the store was created)");
    return new VercelBlobStore(vercelBlobApi(token, access), { namespace: (env.BLOB_PREFIX ?? "").trim() });
  }
  throw new Error(`unsupported STORAGE_DRIVER '${driver}': not available yet (supported: local, dir, blob)`);
}
