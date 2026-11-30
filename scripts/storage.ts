/**
 * Move files between DATA_DIR and the shared store by hand (STORAGE_DRIVER must be set).
 *
 *   npm run storage -- list projects/office-skit/
 *   npm run storage -- push projects/office-skit/     upload new or changed files, never deletes
 *   npm run storage -- pull projects/office-skit/     download new or changed files, never deletes
 *
 * A prefix ending in "/" is a folder; without it, it is one exact file (e.g. characters.json).
 */
import { dataDir } from "../src/analyze/run";
import { loadEnv } from "../src/lib/env";
import { pullPrefix, pushPrefix, storeFromEnv } from "../src/storage";

const mb = (n: number): string => `${(n / 1e6).toFixed(1)} MB`;

async function main(): Promise<void> {
  loadEnv();
  const [command, prefix] = process.argv.slice(2);
  if (!command || !prefix || !["list", "push", "pull"].includes(command)) {
    console.error("usage: npm run storage -- <list|push|pull> <prefix>   e.g. projects/office-skit/");
    process.exit(2);
  }
  const store = storeFromEnv(process.env);
  if (!store) {
    console.error("STORAGE_DRIVER is not set (use 'blob' or 'dir'), so there is no store to talk to.");
    process.exit(2);
  }
  if (command === "list") {
    const items = await store.list(prefix);
    for (const o of items) console.log(`${mb(o.size).padStart(10)}  ${new Date(o.modifiedMs).toISOString()}  ${o.key}`);
    console.log(`${items.length} file(s), ${mb(items.reduce((s, o) => s + o.size, 0))}`);
    return;
  }
  const run = command === "push" ? pushPrefix : pullPrefix;
  const r = await run(store, dataDir(), prefix);
  console.log(`${command}: ${r.transferred} of ${r.files} file(s) moved (${mb(r.bytes)})`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
