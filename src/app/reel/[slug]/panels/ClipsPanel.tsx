"use client";

import type { ClipSite } from "../../../../lib/clip-site";
import type { SceneCard } from "../../../../scenes/cards";
import type { VideoFormat } from "../../../../schemas";
import type { ClipCard } from "../../../../script/cards";
import { ClipCards } from "../ClipCards";
import { ClipsUploader, type ClipInfo } from "../ClipsUploader";
import { SceneImages } from "./SceneImages";

interface Props {
  slug: string;
  cards: ClipCard[];
  scenes: SceneCard[];
  /** Called after a scene picture changed, so the page refreshes. */
  onChanged: () => void;
  site: ClipSite;
  allText: string;
  clips: ClipInfo[];
  format?: VideoFormat;
  onUploaded: () => void;
}

/** Step 3: the prompts to copy, then the upload box. */
export function ClipsPanel({ slug, cards, scenes, onChanged, site, allText, clips, format, onUploaded }: Props) {
  return (
    <div>
      <SceneImages slug={slug} scenes={scenes} onChanged={onChanged} />
      <ClipCards cards={cards} site={site} allText={allText} format={format} />
      <h3 className="sub">2. Upload the clips</h3>
      <ClipsUploader slug={slug} clips={clips} labels={Object.fromEntries(cards.map((c) => [c.slot, `${c.slot} · ${c.character}`]))} format={format} disabled={false} onQueued={onUploaded} />
    </div>
  );
}
