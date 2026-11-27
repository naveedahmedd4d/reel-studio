import Link from "next/link";
import { notFound } from "next/navigation";
import { characterImages, getReelDetail, listCharacterNames } from "../../../lib/data";
import { CLIP_SETTINGS, allPromptsText, clipCards } from "../../../script/cards";
import { ClipCards } from "./ClipCards";
import { Console } from "./Console";

export const dynamic = "force-dynamic";

export default async function ReelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await getReelDetail(slug);
  if (!d) notFound();
  const { reel, script, clips, timelines, renders, hasBeats } = d;
  const clipBySlot = new Map(clips.map((c) => [c.slot, c]));
  return (
    <>
      <p className="crumb"><Link href="/">Reels</Link> / {reel.slug}</p>
      <h1 className="title">{reel.title ?? reel.slug}</h1>
      <p className="lede">{reel.state.replace("_", " ")} · {reel.language} · audio: {reel.audioSource}</p>

      {script && (() => {
        const cards = clipCards(script, { characterImages: characterImages(), status: Object.fromEntries(clips.map((c) => [c.slot, c.status])) });
        return <ClipCards cards={cards} settings={CLIP_SETTINGS} allText={allPromptsText(cards)} />;
      })()}

      <Console
        slug={reel.slug}
        state={reel.state}
        hasOriginal={!!reel.originalKey}
        hasBeats={hasBeats}
        hasScript={!!script}
        hasTimeline={timelines.length > 0}
        characters={listCharacterNames()}
        clips={(script?.clips ?? []).map((c) => ({ slot: c.slot, status: clipBySlot.get(c.slot)?.status ?? "missing", warnings: (clipBySlot.get(c.slot)?.warnings as string[] | undefined) ?? [] }))}
        renders={renders}
      />

      <section aria-labelledby="script-h">
        <h2 id="script-h" className="section">Script</h2>
        {!script ? (
          <p className="empty">No script yet.</p>
        ) : (
          <ol className="lines">
            {script.lines.map((l) => {
              const clip = script.clips.find((c) => c.lineIds.includes(l.id));
              const status = clip ? clipBySlot.get(clip.slot)?.status : undefined;
              return (
                <li key={l.id} className="line">
                  <span className="line-slot">{clip?.slot ?? "–"}</span>
                  <div>
                    <p className="line-who">{l.character}</p>
                    <p className="line-text" lang={l.language === "ur" ? "ur-Latn" : "en"}>{l.text.roman ?? l.text.en ?? l.text.ur}</p>
                    {l.text.ur && <p className="line-ur" lang="ur" dir="rtl">{l.text.ur}</p>}
                    {l.text.en && l.text.roman && <p className="line-en">{l.text.en}</p>}
                    {l.motion && <p className="line-motion">{l.motion}</p>}
                  </div>
                  <span className={`chip chip-${status ?? "missing"}`}>{status ?? "no clip"}</span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby="tl-h">
        <h2 id="tl-h" className="section">Timelines</h2>
        {timelines.length === 0 ? (
          <p className="empty">Nothing built yet.</p>
        ) : (
          <ul className="tls">
            {timelines.map((t) => {
              const j = t.json as { durationSec: number; pieces: unknown[]; captions: unknown[]; audioSource: string };
              return (
                <li key={t.lang} className="tl">
                  <strong>{t.lang.toUpperCase()}</strong>
                  <span>{j.durationSec.toFixed(1)}s</span>
                  <span>{j.pieces.length} pieces</span>
                  <span>{j.captions.length} captions</span>
                  <span>audio: {j.audioSource}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
