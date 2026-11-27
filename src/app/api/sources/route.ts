import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../db/client";
import { sources } from "../../../db/schema";
import { handle } from "../../../lib/api";
import { parseSourceInput } from "../../../discover/normalize";
import { HttpError } from "../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(req, async () => Response.json({ sources: await getDb().db.select().from(sources).orderBy(sources.id) }));
}

const body = z.object({ input: z.string().trim().min(1).max(300), platform: z.enum(["youtube", "instagram", "tiktok"]).optional() });

/** Follow a channel: a profile link, or a handle plus a platform. */
export function POST(req: Request) {
  return handle(req, async () => {
    const { input, platform } = body.parse(await req.json());
    const ref = parseSourceInput(input, platform);
    if (!ref || ref.platform === "other") throw new HttpError(400, "I could not read that. Paste a channel or profile link, or pick a platform and type the handle.");
    const { db } = getDb();
    const [row] = await db.insert(sources).values({ platform: ref.platform, handle: ref.handle }).onConflictDoUpdate({ target: [sources.platform, sources.handle], set: { follow: true } }).returning();
    return Response.json({ source: row }, { status: 201 });
  });
}

export function DELETE(req: Request) {
  return handle(req, async () => {
    const id = Number(new URL(req.url).searchParams.get("id"));
    if (!Number.isInteger(id)) throw new HttpError(400, "invalid id");
    await getDb().db.delete(sources).where(eq(sources.id, id));
    return Response.json({ ok: true });
  });
}
