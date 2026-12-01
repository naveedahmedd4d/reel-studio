import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "../../../auth/page";
import { characterImages, getReelDetail, listCharacterNames, listMusic } from "../../../lib/data";
import { loadClipSite } from "../../../lib/clip-site-store";
import { allPromptsText, clipCards } from "../../../script/cards";
import { ReelActions } from "../../ReelActions";
import { timelineNotes } from "../../../align/notes";
import { sceneCards } from "../../../scenes/cards";
import { listSceneImages } from "../../../scenes/files";
import { files } from "../../../files";
import { Flow } from "./Flow";

export const dynamic = "force-dynamic";

export default async function ReelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireSession(`/reel/${slug}`);
  const d = await getReelDetail(slug);
  if (!d) notFound();
  const { reel, script, clips, timelines, renders, beats, transcript } = d;
  const site = await loadClipSite(files());
  const images = await characterImages();
  const sceneImages = await listSceneImages(files(), slug);
  const cards = script ? clipCards(script, { characterImages: images, status: Object.fromEntries(clips.map((c) => [c.slot, c.status])), sceneImages }) : [];
  const bySlot = new Map(clips.map((c) => [c.slot, c]));
  return (
    <>
      <p className="crumb"><Link href="/reels">Reels</Link> / {reel.slug}</p>
      <h1 className="title">{reel.title ?? reel.slug}</h1>
      <p className="lede">{reel.language === "ur" ? "Urdu" : reel.language === "en" ? "English" : "Urdu and English"} · audio: {reel.audioSource}</p>
      <ReelActions slug={reel.slug} title={reel.title ?? reel.slug} after="home" />
      <Flow
        slug={reel.slug}
        state={reel.state}
        hasOriginal={!!reel.originalKey}
        beats={beats}
        transcript={transcript}
        script={script}
        characters={(await listCharacterNames()).map((name) => ({ name, image: images[name] ?? null }))}
        clips={(script?.clips ?? []).map((c) => ({ slot: c.slot, status: bySlot.get(c.slot)?.status ?? "missing", warnings: (bySlot.get(c.slot)?.warnings as string[] | undefined) ?? [] }))}
        cards={cards}
        scenes={script ? sceneCards(script, { characterImages: images, sceneImages }) : []}
        site={site}
        allText={allPromptsText(cards)}
        timelines={timelines.map((t) => {
          const j = t.json as { durationSec: number; pieces: unknown[]; captions: unknown[]; report?: { slot: string; warnings: string[] }[] };
          return { lang: t.lang, durationSec: j.durationSec, pieces: j.pieces.length, captions: j.captions.length, notes: timelineNotes(j.report) };
        })}
        renders={renders}
        music={await listMusic()}
      />
    </>
  );
}
