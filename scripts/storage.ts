/**
 * Move or remove files in the shared store by hand (STORAGE_DRIVER must be set).
 *
 *   npm run storage -- list projects/office-skit/
 *   npm run storage -- push projects/office-skit/     upload new or changed files, never deletes
 *   npm run storage -- pull projects/office-skit/     download new or changed files, never deletes
 *   npm run storage -- delete projects/office-skit/ [--keep renders/] [--keep original/] [--yes]
 *
 * delete only touches the STORE (not DATA_DIR) and is a dry run until you add --yes. It accepts one reel folder or one
 * exact file, never `projects/` or anything shallower. --keep (repeatable) spares a sub-folder, e.g. the finished renders.
 * Note: sync never deletes, so a machine that still has the files locally can push them back; delete the local copy too
 * if you want them gone for good.
 *
 * A prefix ending in "/" is a folder; without it, it is one exact file.
 */
import { dataDir } from "../src/analyze/run";
import { loadEnv } from "../src/lib/env";
import { planDelete, pullPrefix, pushPrefix, storeFromEnv } from "../src/storage";

const mb = (n: number): string => `${(n / 1e6).toFixed(1)} MB`;

function parse(argv: string[]): { command?: string; prefix?: string; keep: string[]; yes: boolean } {
  const positional: string[] = [];
  const keep: string[] = [];
  let yes = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--yes") yes = true;
    else if (a === "--keep") {
      const v = argv[++i];
      if (!v) throw new Error("--keep needs a folder, e.g. --keep renders/");
      keep.push(v);
    } else positional.push(a);
  }
  return { command: positional[0], prefix: positional[1], keep, yes };
}

async function main(): Promise<void> {
  loadEnv();
  const { command, prefix, keep, yes } = parse(process.argv.slice(2));
  if (!command || !prefix || !["list", "push", "pull", "delete"].includes(command)) {
    console.error("usage: npm run storage -- <list|push|pull|delete> <prefix> [--keep <folder>]... [--yes]   e.g. projects/office-skit/");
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
  if (command === "delete") {
    const plan = planDelete(await store.list(prefix), prefix, keep);
    for (const o of plan.kept) console.log(`keep    ${mb(o.size).padStart(9)}  ${o.key}`);
    for (const o of plan.remove) console.log(`delete  ${mb(o.size).padStart(9)}  ${o.key}`);
    console.log(`${plan.remove.length} file(s) to delete (${mb(plan.removeBytes)}), ${plan.kept.length} kept`);
    if (plan.remove.length === 0) return;
    if (!yes) {
      console.log("dry run: nothing was deleted. Add --yes to delete these from the store.");
      return;
    }
    await store.delete(plan.remove.map((o) => o.key));
    const left = (await store.list(prefix)).length;
    console.log(`deleted ${plan.remove.length} file(s); ${left} left under ${prefix}`);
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
