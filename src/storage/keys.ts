/**
 * A store key is relative to DATA_DIR, uses forward slashes, and never leaves it.
 * Returns the key unchanged, or throws. Used by backends that have no file system to protect them (Blob).
 */
export function assertStoreKey(key: string): string {
  const bad = key.length === 0 || key.startsWith("/") || key.includes("\\") || /^[A-Za-z]:/.test(key) || key.split("/").includes("..");
  if (bad) throw new Error(`invalid storage key: ${JSON.stringify(key)}`);
  return key;
}
