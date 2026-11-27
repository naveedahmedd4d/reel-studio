import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../db/client";
import { reels } from "../../../db/schema";
import { handle } from "../../../lib/api";
import { slugify } from "../../../lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ title: z.string().trim().min(1).max(120), language: z.enum(["ur", "en", "mixed"]).default("ur") });

export function POST(req: Request) {
  return handle(req, async () => {
    const { title, language } = body.parse(await req.json());
    const { db } = getDb();
    const base = slugify(title);
    let slug = base;
    for (let i = 2; (await db.select({ id: reels.id }).from(reels).where(eq(reels.slug, slug))).length > 0; i++) slug = `${base}-${i}`;
    await db.insert(reels).values({ slug, title, language, audioSource: "clip_voice" });
    return Response.json({ slug }, { status: 201 });
  });
}
