import Link from "next/link";
import { requireSession } from "../../auth/page";
import { listReels } from "../../lib/data";
import { ReelActions } from "../ReelActions";

export const dynamic = "force-dynamic";

const STEPS = ["new", "analyzing", "analyzed", "scripted", "waiting_clips", "aligning", "built"] as const;
const LABEL: Record<string, string> = {
  new: "New", analyzing: "Analyzing", analyzed: "Analyzed", scripted: "Scripted", waiting_clips: "Waiting for clips",
  aligning: "Aligning", built: "Built", failed: "Failed",
};

export default async function ReelsPage() {
  await requireSession("/reels");
  const reels = await listReels();
  return (
    <>
      <h1 className="title">Reels</h1>
      <p className="lede">Every reel moves left to right: analyze, script, clips, align, build.</p>
      {reels.length === 0 ? (
        <p className="empty">No reels yet. <Link href="/new">Create one</Link>, or run <code>npm run backfill</code> to import your existing projects.</p>
      ) : (
        <ul className="reels">
          {reels.map((r, i) => {
            const at = STEPS.indexOf(r.state as (typeof STEPS)[number]);
            return (
              <li key={r.slug} className="reel" style={{ ["--i" as string]: i }}>
                <Link href={`/reel/${r.slug}`} className="reel-link">
                  <span className="reel-no">{String(i + 1).padStart(2, "0")}</span>
                  <span className="reel-main">
                    <span className="reel-title">{r.title ?? r.slug}</span>
                    <span className="reel-meta">{r.slug} · {r.language} · audio: {r.audioSource}</span>
                    <span className="track" aria-label={`Progress: ${LABEL[r.state] ?? r.state}`}>
                      {STEPS.map((s, k) => <span key={s} className={k <= at ? "tick tick-on" : "tick"} />)}
                    </span>
                  </span>
                  <span className="reel-side">
                    <span className={`chip chip-${r.state}`}>{LABEL[r.state] ?? r.state}</span>
                    <span className="reel-clips">{r.clipsReady}/{r.clipsTotal} clips</span>
                  </span>
                </Link>
                <ReelActions slug={r.slug} title={r.title ?? r.slug} />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
