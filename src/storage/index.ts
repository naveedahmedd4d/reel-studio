import { DirStore } from "./dir-store";
import type { ObjectStore } from "./types";

export type { ObjectInfo, ObjectStore } from "./types";
export { DirStore } from "./dir-store";
export { pullPrefix, pushPrefix, type SyncResult } from "./sync";
export { syncPlan, type SyncPlan } from "./plan";
export { withJobSync } from "./job-sync";

/**
 * Pick the store from the environment.
 *   STORAGE_DRIVER unset or "local"  -> null: files stay in DATA_DIR on this machine (the Mac default)
 *   STORAGE_DRIVER=dir + STORAGE_DIR -> a folder acting as the shared store (testing, or a mounted drive)
 * R2 / Blob / S3 drivers are added later; asking for one now fails loudly rather than quietly using local disk.
 */
export function storeFromEnv(env: Record<string, string | undefined>): ObjectStore | null {
  const driver = (env.STORAGE_DRIVER ?? "").trim();
  if (!driver || driver === "local") return null;
  if (driver === "dir") {
    const dir = (env.STORAGE_DIR ?? "").trim();
    if (!dir) throw new Error("STORAGE_DRIVER=dir needs STORAGE_DIR (the folder to use as the store)");
    return new DirStore(dir);
  }
  throw new Error(`unsupported STORAGE_DRIVER '${driver}': not available yet (supported: local, dir)`);
}
