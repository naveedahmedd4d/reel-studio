"use client";

import { useCallback, useEffect, useState } from "react";
import { sendJson } from "../../lib/client";

interface Saved { hasToken: boolean; tokenHint: string; canStoreKey: boolean; source: "none" | "saved" | "environment" }

/** Settings: the Apify token used for the daily viral lists and reliable Instagram and TikTok reading. */
export function ApifyPanel() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const apply = useCallback((s: Saved) => { setSaved(s); setToken(""); }, []);
  useEffect(() => {
    fetch("/api/settings/apify").then((r) => r.json()).then((s: Saved) => apply(s)).catch(() => setError("Could not load the Apify setting."));
  }, [apply]);

  if (!saved) return <section aria-labelledby="apify-h"><h2 id="apify-h" className="section">Apify key</h2><p className="hint">{error || "Loading…"}</p></section>;

  const fromEnv = saved.source === "environment";
  const act = async (fn: () => Promise<void>) => {
    setError(""); setMessage(""); setBusy(true);
    try { await fn(); } catch (err) { setError(err instanceof Error ? err.message : "failed"); } finally { setBusy(false); }
  };
  const save = (e: React.FormEvent) => { e.preventDefault(); void act(async () => { apply(await sendJson<Saved>("PUT", "/api/settings/apify", { token })); setMessage("Saved. The worker uses it from its next job."); }); };
  const test = () => void act(async () => {
    const r = await sendJson<{ username: string; plan: string }>("POST", "/api/settings/apify/test", { token });
    setMessage(`It works. This token belongs to the Apify account “${r.username}” (plan: ${r.plan}).`);
  });
  const remove = () => void act(async () => { apply(await sendJson<Saved>("DELETE", "/api/settings/apify")); setMessage("The saved token was removed."); });

  return (
    <section aria-labelledby="apify-h">
      <h2 id="apify-h" className="section">Apify key</h2>
      <p className="hint">
        Used for the daily viral lists and for reading Instagram and TikTok reliably. Copy your token from Apify, <strong>Settings → API &amp; Integrations</strong>.
        Each viral run is a paid Apify run, so it only runs when you switch it on.
      </p>
      {fromEnv && <p className="hint" role="status">A token is set in the server&rsquo;s environment (<code>APIFY_TOKEN</code>), which wins over anything saved here.</p>}
      {!saved.canStoreKey && !fromEnv && (
        <p className="error" role="status">To save a token here, first set <code>SETTINGS_ENCRYPTION_KEY</code> (any random text of 32 or more characters) for the app and the worker. The token is stored encrypted with it.</p>
      )}
      <form className="form" onSubmit={save} noValidate>
        <label className="field"><span>Apify token</span>
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} disabled={fromEnv || !saved.canStoreKey} autoComplete="off" spellCheck={false} maxLength={300}
            placeholder={saved.hasToken ? `Saved (ends in ${saved.tokenHint}). Leave blank to keep it.` : "apify_api_…"} />
          <small>Stored encrypted and never shown again. It is only ever sent to api.apify.com.</small></label>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p className="hint" role="status">{message}</p>}
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || fromEnv || token.trim() === ""}>Save</button>
          <button className="btn btn-sm" type="button" onClick={test} disabled={busy || (token.trim() === "" && !saved.hasToken)}>Test token</button>
          {saved.source === "saved" && <button className="btn btn-sm btn-danger" type="button" onClick={remove} disabled={busy}>Remove saved token</button>}
        </div>
      </form>
    </section>
  );
}
