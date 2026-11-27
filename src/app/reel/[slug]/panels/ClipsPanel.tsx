"use client";

import type { ClipCard } from "../../../../script/cards";
import { ClipCards } from "../ClipCards";
import { ClipsUploader, type ClipInfo } from "../ClipsUploader";

interface Props {
  slug: string;
  cards: ClipCard[];
  settings: readonly { label: string; value: string }[];
  allText: string;
  clips: ClipInfo[];
  onUploaded: () => void;
}

/** Step 3: the prompts to copy, then the upload box. */
export function ClipsPanel({ slug, cards, settings, allText, clips, onUploaded }: Props) {
  return (
    <div>
      <ClipCards cards={cards} settings={settings} allText={allText} />
      <h3 className="sub">2. Upload the clips</h3>
      <ClipsUploader slug={slug} clips={clips} disabled={false} onQueued={onUploaded} />
    </div>
  );
}
