"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_PER_HASHTAG, parseHashtags } from "../../discover/instagram";
import { sendJson } from "../../lib/client";
import { estimate, usd } from "../../viral/estimate";
import { usePoll } from "./use-poll";

interface Setting {
  platform: "tiktok" | "instagram"; enabled: boolean; hashtags: string[]; perHashtag: number; runHour: number;
  lastRunAt: string | null; lastStatus: string | null; lastItems: number | null; lastNew: number | null;
}
interface ViralData { settings: Setting[]; tokenSet: boolean; freeCreditUsd: number }
type Draft = { enabled: boolean; hashtags: string; perHashtag: number; runHour: number };

const NAME = { tiktok: "TikTok", instagram: "Instagram" } as const;
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

function Card({ s, tokenSet, freeCreditUsd, workerOnline, onChanged }: {
  s: Setting; tokenSet: boolean; freeCreditUsd: number; workerOnline: boolean; onChanged: () => void;
}) {
  const server: Draft = { enabled: s.enabled, hashtags: s.hashtags.join(", "), perHashtag: s.perHashtag, runHour: s.runHour };
  const serverKey = JSON.stringify(server);
  const [draft, setDraft] = useState<Draft>(server);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const seenKey = useRef(serverKey);

  // Adopt a newer saved value, but never overwrite what the user is in the middle of typing.
  useEffect(() => {
    if (serverKey !== seenKey.current) {
      if (JSON.stringify(draft) === seenKey.current) setDraft(JSON.parse(serverKey) as Draft);
      seenKey.current = serverKey;
    }
  }, [serverKey, draft]);

  const dirty = JSON.stringify(draft) !== serverKey;
  let tags: string[] = [];
  let problem = "";
  if (!draft.hashtags.trim()) problem = "Add at least one hashtag.";
  else { try { tags = parseHashtags(draft.hashtags); } catch (e) { problem = e instanceof Error ? e.message : "invalid hashtags"; } }
  if (!problem && (!Number.isInteger(draft.perHashtag) || draft.perHashtag < 1 || draft.perHashtag > MAX_PER_HASHTAG)) problem = `Videos per hashtag must be a whole number from 1 to ${MAX_PER_HASHTAG}.`;
  const est = estimate(s.platform, tags.length, Number.isInteger(draft.perHashtag) ? draft.perHashtag : 0);
  const overFree = est.perMonthUsd > freeCreditUsd;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(""); setMessage("");
    try { await fn(); setMessage(done); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "failed"); } finally { setBusy(false); }
  };
  const save = (d: Draft, done = "Saved.") => run(() => sendJson("PUT", "/api/viral", { platform: s.platform, ...d }), done);
  const lastRun = s.lastRunAt
    ? `${new Date(s.lastRunAt).toLocaleString()}: ${s.lastStatus === "ok" ? `${s.lastItems ?? 0} items, ${s.lastNew ?? 0} new in the feed` : s.lastStatus}`
    : "never";

  return (
    <li className="auto-card">
      <div className="auto-head">
        <h3>{NAME[s.platform]}</h3>
        <label className="switch">
          <input type="checkbox" role="switch" checked={draft.enabled} disabled={busy || !tokenSet || !!problem}
            onChange={(e) => { const next = { ...draft, enabled: e.target.checked }; setDraft(next); void save(next, next.enabled ? "Auto is on." : "Auto is off."); }} />
          <span>Auto daily: {draft.enabled ? "ON" : "OFF"}</span>
        </label>
      </div>

      <div className="auto-fields">
        <label className="field"><span>Hashtags (up to 6, separated by commas)</span>
          <input value={draft.hashtags} onChange={(e) => setDraft({ ...draft, hashtags: e.target.value })} maxLength={300} aria-invalid={!!problem} /></label>
        <label className="field"><span>Videos per hashtag</span>
          <input type="number" min={1} max={MAX_PER_HASHTAG} value={Number.isNaN(draft.perHashtag) ? "" : draft.perHashtag}
            onChange={(e) => setDraft({ ...draft, perHashtag: e.target.value === "" ? Number.NaN : Number(e.target.value) })} /></label>
        <label className="field"><span>Run daily from</span>
          <select value={draft.runHour} onChange={(e) => setDraft({ ...draft, runHour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select></label>
      </div>

      {problem
        ? <p className="error" role="alert">{problem}</p>
        : <p className={overFree ? "error" : "hint"}>
            Up to {est.items} items per run, about {usd(est.perRunUsd)} a run, about {usd(est.perMonthUsd)} a month if Auto stays on.
            {overFree && ` That is more than the free ${usd(freeCreditUsd)} a month.`}
            {s.platform === "instagram" && " About half of Instagram items are photos, so expect fewer videos than items."}
          </p>}

      <div className="btn-row">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !dirty || !!problem} onClick={() => void save(draft)}>Save</button>
        <button type="button" className="btn btn-sm" disabled={busy || dirty || !tokenSet || !!problem} onClick={() => void run(() => sendJson("POST", "/api/viral/run", { platform: s.platform }), "Run queued. It shows under Activity.")}>
          Run now
        </button>
        {dirty && <span className="hint">Unsaved changes</span>}
      </div>
      {message && <p className="hint" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {draft.enabled && !workerOnline && <p className="notice" role="alert">Auto runs only while the worker is running (<code>npm run worker</code>), and it is offline.</p>}
      <p className="auto-last">Last run: {lastRun}</p>
    </li>
  );
}

/** The daily viral lists: an Auto switch and editable numbers per platform. */
export function AutoRuns({ workerOnline, onChanged }: { workerOnline: boolean; onChanged: () => void }) {
  const { data, reload } = usePoll<ViralData>("/api/viral");
  return (
    <section aria-labelledby="auto-h">
      <h2 id="auto-h" className="section">Daily viral lists</h2>
      <p className="hint">Each run is one paid Apify run for Pakistani hashtags. The best videos by views per hour are added to the feed above.</p>
      {data && !data.tokenSet && <p className="notice" role="alert">Add your Apify token under <a href="/settings">Settings</a> to use this. Nothing can run without it.</p>}
      <ul className="auto-grid">
        {(data?.settings ?? []).map((s) => (
          <Card key={s.platform} s={s} tokenSet={data!.tokenSet} freeCreditUsd={data!.freeCreditUsd} workerOnline={workerOnline}
            onChanged={() => { void reload(); onChanged(); }} />
        ))}
      </ul>
    </section>
  );
}
