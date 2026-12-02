/** Pure parts of `npm run local` (the one command that runs the website and the worker on this computer). */
export interface LocalArgs { shared: boolean; prod: boolean; port: number; noWorker: boolean }

export function parseLocalArgs(argv: readonly string[]): LocalArgs {
  const a: LocalArgs = { shared: false, prod: false, port: 3000, noWorker: false };
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i]!;
    if (f === "--shared") a.shared = true;
    else if (f === "--prod") a.prod = true;
    else if (f === "--no-worker") a.noWorker = true;
    else if (f === "--port") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("--port needs a number from 1 to 65535");
      a.port = n;
    } else throw new Error(`unknown option ${f} (options: --shared, --prod, --port <n>, --no-worker)`);
  }
  return a;
}

type Env = Record<string, string | undefined>;

/**
 * The environment for one of the two processes. Shared mode keeps the files in the shared file store (Vercel Blob), exactly like the
 * live site: the website reads and writes the store, and the worker syncs each job's folder with it. Plain mode uses DATA_DIR on this disk.
 */
export function childEnv(base: Env, args: LocalArgs, who: "web" | "worker"): Env {
  if (!args.shared) return { ...base };
  return { ...base, STORAGE_DRIVER: "blob", ...(who === "web" ? { FILES_MODE: "store" } : {}) };
}

export interface PreflightInput {
  hasDb: boolean;
  hasDataDir: boolean;
  tools: { ffmpeg: boolean; ytdlp: boolean; python: boolean };
  shared: boolean;
  hasBlobToken: boolean;
  hasEncryptionKey: boolean;
}

/** What must be fixed before starting (errors), and what only limits some steps (warnings). */
export function preflight(i: PreflightInput): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!i.hasDb) errors.push("DATABASE_URL is not set (put it in .env.local).");
  if (!i.shared && !i.hasDataDir) errors.push("DATA_DIR is not set (the folder for your reels, in .env.local). Or use --shared to keep files in the file store.");
  if (i.shared && !i.hasBlobToken) errors.push("--shared needs BLOB_READ_WRITE_TOKEN in .env.local.");
  if (i.shared && !i.hasEncryptionKey) warnings.push("SETTINGS_ENCRYPTION_KEY is not set: the gateway and Apify keys saved in Settings cannot be read.");
  if (!i.tools.ffmpeg) warnings.push("ffmpeg was not found: clips, voices and videos cannot be processed (brew install ffmpeg).");
  if (!i.tools.ytdlp) warnings.push("yt-dlp was not found in pipeline/.venv: pasting video links, My Studio and caption downloads will fail (pipeline/.venv/bin/pip install -r pipeline/requirements.txt).");
  if (!i.tools.python) warnings.push("The Python tools were not found (pipeline/.venv): narrator voices will fail. See the README.");
  return { errors, warnings };
}

/** Label each line of a stream. Partial lines wait for the rest; call flush() at the end. */
export function prefixLines(label: string, write: (line: string) => void): ((chunk: string) => void) & { flush: () => void } {
  let rest = "";
  const emit = (line: string) => { if (line.trim()) write(`[${label}] ${line}`); };
  const feed = ((chunk: string) => {
    const parts = (rest + chunk).split("\n");
    rest = parts.pop() ?? "";
    parts.forEach(emit);
  }) as ((chunk: string) => void) & { flush: () => void };
  feed.flush = () => { emit(rest); rest = ""; };
  return feed;
}
