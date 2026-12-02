"use client";

import { useState } from "react";
import { postJson } from "../../lib/client";
import { sourceLabel } from "./Feed";

export interface Source { id: number; platform: string; handle: string; lastSyncedAt: string | null }
const MODE: Record<string, string> = { api: "automatic (official API)", apify: "automatic (Apify)", ytdlp: "automatic (best effort)", manual: "manual, paste links" };

export function Sources({ sources, modes, onChanged }: { sources: Source[]; modes: Record<string, string>; onChanged: () => void }) {
  const [input, setInput] = useState("");
  const [platform, setPlatform] = useState("youtube");
  const [error, setError] = useState("");
  const [region, setRegion] = useState("PK");
  const run = async (fn: () => Promise<unknown>) => { setError(""); try { await fn(); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "failed"); } };

  return (
    <section aria-labelledby="src-h">
      <h2 id="src-h" className="section">Channels you follow</h2>
      <ul className="modes">
        {(["youtube", "instagram", "tiktok"] as const).map((p) => (
          <li key={p}><strong>{p}</strong> {MODE[modes[p] ?? "manual"]}</li>
        ))}
      </ul>
      <p className="hint">Instagram and TikTok are often blocked. Add your Apify token in <a href="/settings">Settings</a> for reliable syncing, or paste links. Add <code>YOUTUBE_API_KEY</code> for YouTube's official API.</p>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await postJson("/api/sources", { input, platform }); setInput(""); }); }}>
        <label className="sr" htmlFor="src-in">Channel link or handle</label>
        <input id="src-in" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Channel link, or @handle" required maxLength={300} />
        <label className="sr" htmlFor="src-pl">Platform (for a bare handle)</label>
        <select id="src-pl" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="youtube">YouTube</option><option value="instagram">Instagram</option><option value="tiktok">TikTok</option>
        </select>
        <button className="btn btn-sm" type="submit">Follow</button>
      </form>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void run(() => postJson("/api/sources", { input: `trending:${region}` })); }}>
        <label htmlFor="trend-rg">What is trending in (country code)</label>
        <input id="trend-rg" value={region} onChange={(e) => setRegion(e.target.value.toUpperCase())} pattern="[A-Za-z]{2}" maxLength={2} size={3} required />
        <button className="btn btn-sm" type="submit">Follow trending</button>
      </form>
      {modes.youtube !== "api" && <p className="hint">Country trending needs <code>YOUTUBE_API_KEY</code> (in <code>.env</code> or <code>.env.local</code>). It refreshes about once a day while the worker runs.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {sources.length > 0 && (
        <ul className="sources">
          {sources.map((s) => (
            <li key={s.id}>
              <span><strong>{sourceLabel(s.handle)}</strong> <em>{s.platform}</em></span>
              <span className="src-meta">{s.lastSyncedAt ? `synced ${new Date(s.lastSyncedAt).toLocaleString()}` : "not synced yet"}</span>
              <button className="btn btn-sm" onClick={() => run(() => postJson(`/api/sources/${s.id}/sync`, {}))}>Sync</button>
              <button className="btn btn-sm" aria-label={`Unfollow ${s.handle}`} onClick={() => run(() => fetch(`/api/sources?id=${s.id}`, { method: "DELETE" }))}>Unfollow</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
