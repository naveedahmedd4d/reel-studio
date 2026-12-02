"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendJson } from "../../lib/client";

interface Saved { url: string; hasKey: boolean; keyHint: string; enabled: boolean; canStoreKey: boolean; source: "none" | "saved" | "environment" }
type Test = { state: "idle" } | { state: "running"; text: string } | { state: "ok"; text: string } | { state: "bad"; text: string };
interface Check { status: "RUNNING" | "DONE" | "FAILED" | "TIMED_OUT"; reply?: string; error?: string }

const POLL_MS = 3_000;
const GIVE_UP_MS = 180_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Settings: the Claude LLM gateway (your routine behind an API). Save its endpoint and key, switch it on, and try it. */
export function GatewayPanel() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [test, setTest] = useState<Test>({ state: "idle" });
  const attempt = useRef(0); // a newer test (or leaving the page) stops an older one that is still waiting

  const apply = useCallback((s: Saved) => { setSaved(s); setUrl(s.url); setEnabled(s.enabled); setKey(""); }, []);
  useEffect(() => {
    fetch("/api/settings/gateway").then((r) => r.json()).then((s: Saved) => apply(s)).catch(() => setError("Could not load the saved gateway settings."));
    return () => { attempt.current++; };
  }, [apply]);

  if (!saved) return <section aria-labelledby="gw-h"><h2 id="gw-h" className="section">Claude LLM gateway</h2><p className="hint">{error || "Loading…"}</p></section>;

  const fromEnv = saved.source === "environment";
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setMessage(""); setBusy(true);
    try {
      apply(await sendJson<Saved>("PUT", "/api/settings/gateway", { url, key, enabled }));
      setMessage("Saved. The worker uses it from its next job.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally { setBusy(false); }
  };

  const removeKey = async () => {
    setError(""); setMessage(""); setBusy(true);
    try {
      apply(await sendJson<Saved>("DELETE", "/api/settings/gateway"));
      setMessage("The saved key was removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally { setBusy(false); }
  };

  const runTest = async () => {
    const mine = ++attempt.current;
    setError(""); setMessage("");
    setTest({ state: "running", text: "Starting a small test job on the gateway…" });
    try {
      const { jobId } = await sendJson<{ jobId: string }>("POST", "/api/settings/gateway/test", { step: "start", url, key });
      const began = Date.now();
      while (mine === attempt.current) {
        if (Date.now() - began > GIVE_UP_MS) return setTest({ state: "bad", text: "The gateway accepted the job but the routine has not answered after 3 minutes. Check the gateway's Jobs page and that the routine is enabled." });
        setTest({ state: "running", text: `The gateway accepted the job. Waiting for your routine to answer… ${Math.round((Date.now() - began) / 1000)}s` });
        await sleep(POLL_MS);
        if (mine !== attempt.current) return;
        const c = await sendJson<Check>("POST", "/api/settings/gateway/test", { step: "check", url, key, jobId });
        if (c.status === "DONE") return setTest({ state: "ok", text: `It works. The routine answered: “${c.reply ?? ""}”` });
        if (c.status === "FAILED") return setTest({ state: "bad", text: `The routine reported an error: ${c.error ?? "no reason given"}` });
        if (c.status === "TIMED_OUT") return setTest({ state: "bad", text: "The gateway gave up: the routine never answered. Check that its prompt posts the result back and that it is enabled." });
      }
    } catch (err) {
      if (mine === attempt.current) setTest({ state: "bad", text: err instanceof Error ? err.message : "the test failed" });
    }
  };

  const canTest = !busy && test.state !== "running" && (url.trim() !== "" || saved.url !== "") && (key.trim() !== "" || saved.hasKey);
  return (
    <section aria-labelledby="gw-h">
      <h2 id="gw-h" className="section">Claude LLM gateway</h2>
      <p className="hint">
        Run the story and script writing in your own Claude routine through your gateway, instead of Claude on this computer.
        Copy the <strong>endpoint</strong> and the <strong>key</strong> from the gateway&rsquo;s API keys page. The worker polls the gateway for the answer, so no webhook is needed.
      </p>
      {fromEnv && <p className="hint" role="status">The address and key are set in the server&rsquo;s environment (GATEWAY_URL and GATEWAY_KEY), which wins over anything saved here. The switch below still applies.</p>}
      {!saved.canStoreKey && !fromEnv && (
        <p className="error" role="status">To save a key here, first set <code>SETTINGS_ENCRYPTION_KEY</code> (any random text of 32 or more characters) for the app and the worker. The key is stored encrypted with it.</p>
      )}
      <form className="form" onSubmit={save} noValidate>
        <label className="field"><span>Endpoint</span>
          <input type="text" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://claude-llm.vercel.app/api/v1/run/<endpoint-uuid>" disabled={fromEnv} autoComplete="off" spellCheck={false} maxLength={500} />
          <small>The key&rsquo;s own endpoint, shown next to it on the gateway&rsquo;s API keys page.</small></label>
        <label className="field"><span>API key</span>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={saved.hasKey ? `Saved (ends in ${saved.keyHint}). Leave blank to keep it.` : "ck_live_…"} disabled={fromEnv || !saved.canStoreKey} autoComplete="off" spellCheck={false} maxLength={300} />
          <small>Stored encrypted and never shown again. It is only ever sent to the gateway address above.</small></label>
        <label className="check">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>Use the gateway first when writing stories and scripts (Claude on this computer stays as the fallback)</span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p className="hint" role="status">{message}</p>}
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || fromEnv && enabled === saved.enabled}>Save</button>
          <button className="btn btn-sm" type="button" onClick={() => void runTest()} disabled={!canTest}>{test.state === "running" ? "Testing…" : "Test connection"}</button>
          {saved.source === "saved" && saved.hasKey && <button className="btn btn-sm btn-danger" type="button" onClick={() => void removeKey()} disabled={busy}>Remove saved key</button>}
        </div>
        {test.state !== "idle" && (
          <p className={test.state === "bad" ? "error" : "hint"} role={test.state === "bad" ? "alert" : "status"} aria-live="polite">{test.text}</p>
        )}
      </form>
    </section>
  );
}
