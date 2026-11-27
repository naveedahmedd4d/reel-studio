"use client";

import { useState } from "react";
import { postJson } from "../../lib/client";
import { emptyMessage } from "../../discover/empty";

export interface Candidate {
  id: number; platform: string; url: string; title: string | null; views: number | null; likes: number | null;
  durationSec: number | null; postedAt: string | null; thumbnailUrl: string | null; status: string; sourceHandle: string | null; perDay: number | null;
  perHour: number | null; channelTitle: string | null; pakistani: boolean | null;
}

/** "trending:PK" -> "Trending in PK"; any other handle is shown as it is. */
export const sourceLabel = (handle: string | null) => (handle?.startsWith("trending:") ? `Trending in ${handle.slice(9)}` : handle);

const compact = (n: number | null) => (n == null ? "–" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));
const age = (iso: string | null) => {
  if (!iso) return "date unknown";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};
const secs = (s: number | null) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

export function Feed({ items, sort, onSort, platform, onPlatform, scope, onScope, pk, onPk, onChanged }: {
  items: Candidate[]; sort: string; onSort: (s: string) => void; platform: string; onPlatform: (p: string) => void;
  scope: string; onScope: (s: string) => void; pk: boolean; onPk: (v: boolean) => void; onChanged: () => void;
}) {
  const [error, setError] = useState("");
  const empty = emptyMessage({ platform, scope, pk });
  const act = async (id: number, what: "use" | "dismiss") => {
    setError("");
    try { await postJson(`/api/discover/${id}/${what}`, {}); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "failed"); }
  };
  return (
    <section aria-labelledby="feed-h">
      <h2 id="feed-h" className="section">Feed</h2>
      <div className="toolbar">
        <div role="group" aria-label="Sort" className="seg">
          {[["viral", "Viral now"], ["trending", "Per day"], ["newest", "Newest"], ["views", "Most viewed"]].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={sort === k} className={sort === k ? "seg-on" : ""} onClick={() => onSort(k!)}>{l}</button>
          ))}
        </div>
        <div role="group" aria-label="Show" className="seg">
          {[["", "All"], ["trending", "Country trending"]].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={scope === k} className={scope === k ? "seg-on" : ""} onClick={() => onScope(k!)}>{l}</button>
          ))}
        </div>
        <div role="group" aria-label="Content" className="seg">
          {[[false, "Any content"], [true, "Pakistani only"]].map(([k, l]) => (
            <button key={String(k)} type="button" aria-pressed={pk === k} className={pk === k ? "seg-on" : ""} onClick={() => onPk(k as boolean)}>{l}</button>
          ))}
        </div>
        <div role="group" aria-label="Platform" className="seg">
          {[["", "All"], ["youtube", "YouTube"], ["instagram", "Instagram"], ["tiktok", "TikTok"]].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={platform === k} className={platform === k ? "seg-on" : ""} onClick={() => onPlatform(k!)}>{l}</button>
          ))}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {items.length === 0 ? (
        <p className="empty">{empty.text}{empty.command && <> Run: <code>{empty.command}</code></>}</p>
      ) : (
        <ul className="cards">
          {items.map((c) => (
            <li key={c.id} className="card">
              <div className="thumb">
                {c.thumbnailUrl ? <img src={c.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="thumb-none">no preview</span>}
                {c.durationSec != null && <span className="thumb-dur">{secs(c.durationSec)}</span>}
                <span className="thumb-plat">{c.platform}</span>
              </div>
              <div className="card-body">
                <a className="card-title" href={c.url} target="_blank" rel="noreferrer noopener">{c.title ?? c.url}</a>
                <p className="card-meta">{compact(c.views)} views{c.postedAt ? (sort === "viral" ? ` · ${compact(c.perHour)}/hour` : ` · ${compact(c.perDay)}/day`) : ""} · {age(c.postedAt)}{c.channelTitle ? ` · ${c.channelTitle}` : ""}{c.sourceHandle ? ` · ${sourceLabel(c.sourceHandle)}` : ""}</p>
                <div className="btn-row">
                  {c.status === "selected" ? <span className="chip chip-built">In your reels</span>
                    : <button className="btn btn-primary btn-sm" onClick={() => act(c.id, "use")}>Use as template</button>}
                  <button className="btn btn-sm" onClick={() => act(c.id, "dismiss")} aria-label={`Hide ${c.title ?? "this video"}`}>Hide</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
