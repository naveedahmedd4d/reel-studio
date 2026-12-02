import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../../db/client";
import { getReelBySlug, latestJson } from "../../../../../db/queries";
import { jobs, scripts } from "../../../../../db/schema";
import { narratorLines } from "../../../../../narration/lines";
import { scriptSchema } from "../../../../../schemas";
import { files } from "../../../../../files";
import { handle, slugParam } from "../../../../../lib/api";
import { appendLog, enqueue } from "../../../../../jobs/queue";
import { readGatewaySettings } from "../../../../../settings/gateway";
import { dbKeyValue } from "../../../../../settings/kv";
import { CLOUD_JOB_TYPES, cloudBlocker, cloudMode, triggerCloudWorker } from "../../../../../worker/cloud";
import { HttpError } from "../../../../../lib/security";
import { readOutline } from "../../../../../story/store";
import { readTranscript } from "../../../../../transcript/store";
import { normalizeYoutubeUrl } from "../../../../../transcript/youtube";
import { workerOnline } from "../../../../../lib/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The only job types the page may start. Everything else stays internal to the worker. */
const musicFields = {
  music: z.string().regex(/^(music\/[^/\\]+|PERSONAL\/music)\.(mp3|m4a|wav|aac)$/i).optional(),
  musicVolume: z.number().min(0.02).max(0.6).optional(),
};

const body = z.discriminatedUnion("type", [
  z.object({ type: z.literal("analyze") }),
  z.object({ type: z.literal("fetch_transcript"), url: z.string().max(500) }),
  z.object({ type: z.literal("extract_story") }),
  z.object({ type: z.literal("narrate") }),
  z.object({
    type: z.literal("write_story"),
    characters: z.array(z.string().min(1)).min(1).optional(),
    changeLevel: z.enum(["light", "medium", "heavy"]).default("medium"),
    lineCount: z.number().int().min(4).max(40).default(10),
    format: z.enum(["9:16", "16:9"]).optional(),
    narrator: z.boolean().optional(),
  }),
  z.object({ type: z.literal("write_script"), characters: z.array(z.string().min(1)).min(1).optional() }),
  z.object({ type: z.literal("ingest_clips") }),
  z.object({ type: z.literal("align") }),
  z.object({ type: z.literal("build"), lang: z.enum(["ur", "en", "both"]).default("both"), ...musicFields }),
  z.object({ type: z.literal("preview"), lang: z.enum(["ur", "en", "both"]).default("both"), ...musicFields }),
]);

export function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const rows = await db.select().from(jobs).where(eq(jobs.reelId, reel.id)).orderBy(desc(jobs.id)).limit(12);
    return Response.json({ reelState: reel.state, worker: await workerOnline(), jobs: rows });
  });
}

export function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handle(req, async () => {
    const slug = slugParam((await ctx.params).slug);
    const input = body.parse(await req.json());
    const { db } = getDb();
    const reel = await getReelBySlug(db, slug).catch(() => { throw new HttpError(404, "reel not found"); });
    const cloud = cloudMode(process.env);
    if (cloud) {
      const g = await readGatewaySettings(dbKeyValue(db), process.env);
      const blocked = cloudBlocker(input.type, { cloud, gatewayReady: g.enabled && g.hasKey && g.url !== "" });
      if (blocked) throw new HttpError(400, blocked);
    }
    const busy = await db.select({ id: jobs.id }).from(jobs)
      .where(and(eq(jobs.reelId, reel.id), eq(jobs.type, input.type), inArray(jobs.status, ["queued", "running", "waiting_for_quota"])));
    if (busy.length) throw new HttpError(409, `${input.type} is already queued or running for this reel`);

    const { type, ...rest } = input;
    const payload: Record<string, unknown> = { reelSlug: slug, ...rest };
    if (type === "ingest_clips") {
      if (!(await files().list(`projects/${slug}/incoming/`)).length) throw new HttpError(400, "upload some clips first");
      payload.folder = `projects/${slug}/incoming`;
    }
    if (type === "fetch_transcript") {
      const clean = normalizeYoutubeUrl(String(payload.url));
      if (!clean) throw new HttpError(400, "paste the link of one YouTube video (youtube.com or youtu.be)");
      payload.url = clean;
    }
    if (type === "narrate") {
      const script = scriptSchema.safeParse(await latestJson(db, scripts, reel.id));
      if (!script.success || narratorLines(script.data).length === 0) throw new HttpError(400, "the script has no narrator lines");
    }
    if (type === "extract_story" && !(await readTranscript(files(), slug)).text) throw new HttpError(400, "add the story text first");
    if (type === "write_story" && !(await readOutline(files(), slug))) throw new HttpError(400, "make the story outline first");
    if (type === "analyze" && !reel.originalKey) throw new HttpError(400, "upload the original video first");
    const id = await enqueue(db, type, payload, reel.id);
    // Cloud mode: start a GitHub Actions run now, so nothing has to run on your computer. A failure is written to the job's log.
    if (cloud && (CLOUD_JOB_TYPES as readonly string[]).includes(type)) {
      const started = await triggerCloudWorker(process.env, type);
      if (!started.ok) await appendLog(db, id, `could not start the cloud worker: ${started.reason}`);
      else await appendLog(db, id, "cloud worker started (GitHub Actions); it can take a minute to begin");
    }
    return Response.json({ id }, { status: 201 });
  });
}
