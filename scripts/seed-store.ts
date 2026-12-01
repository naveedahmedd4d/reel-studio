/**
 * Put the files every reel shares into the store, so the web app (on Vercel) and a cloud worker can see them:
 * characters.json, the Characters/ pictures, music/, PERSONAL/music.mp3 and clip-site.json.
 * Run it on the Mac that has them (STORAGE_DRIVER=blob and BLOB_READ_WRITE_TOKEN set):  npm run seed
 * Safe to repeat: only new or changed files are sent, and nothing is ever deleted.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { dataDir } from "../src/analyze/run";
import { loadEnv } from "../src/lib/env";
import { pushPrefix, storeFromEnv } from "../src/storage";

const SHARED = ["characters.json", "clip-site.json", "Characters/", "music/", "PERSONAL/music.mp3"];

async function main(): Promise<void> {
  loadEnv();
  const store = storeFromEnv(process.env);
  if (!store) {
    console.error("STORAGE_DRIVER is not set (use 'blob'), so there is no store to send the files to.");
    process.exit(2);
  }
  const root = dataDir();
  for (const prefix of SHARED) {
    if (!existsSync(path.join(root, prefix))) {
      console.log(`skip   ${prefix} (not in DATA_DIR)`);
      continue;
    }
    const r = await pushPrefix(store, root, prefix);
    console.log(`sent   ${prefix}: ${r.transferred} of ${r.files} file(s), ${(r.bytes / 1e6).toFixed(1)} MB`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
