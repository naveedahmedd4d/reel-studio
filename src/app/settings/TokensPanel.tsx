"use client";

import { useCallback, useEffect, useState } from "react";
import { sendJson } from "../../lib/client";

interface TokenRow { id: number; name: string; prefix: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }

const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : "never");

/** Tokens that let the Chrome extension talk to this app. A token is shown once; only its hash is kept. */
export function TokensPanel() {
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/tokens");
      const d = (await res.json()) as { tokens?: TokenRow[]; error?: string };
      if (!res.ok) throw new Error(d.error ?? "could not load the tokens");
      setTokens(d.tokens ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not load the tokens");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const made = await sendJson<{ token: string }>("POST", "/api/settings/tokens", { name });
      setFresh({ name, token: made.token });
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "could not make the token");
    } finally { setBusy(false); }
  }

  async function revoke(row: TokenRow) {
    if (!window.confirm(`Revoke "${row.name}"? The extension using it will stop working.`)) return;
    setError("");
    try { await sendJson("DELETE", `/api/settings/tokens/${row.id}`); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : "could not revoke the token"); }
  }

  const active = tokens.filter((t) => !t.revokedAt);
  return (
    <section aria-labelledby="tokens-h">
      <h2 id="tokens-h" className="section">Extension tokens</h2>
      <p className="hint">A token pairs the Chrome extension with this app. Make one per computer, paste it into the extension once, and revoke it if a computer is lost.</p>
      <form className="form" onSubmit={create}>
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Office laptop" disabled={busy} required />
        </label>
        <button className="btn" type="submit" disabled={busy || !name.trim()}>{busy ? "Making…" : "Make a token"}</button>
      </form>
      {fresh && (
        <div className="notice" role="status">
          <p><strong>Copy this token now, for “{fresh.name}”.</strong> It is not shown again.</p>
          <p><code className="token-value">{fresh.token}</code></p>
          <div className="btn-row">
            <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(fresh.token)}>Copy</button>
            <button className="btn btn-sm" onClick={() => setFresh(null)}>I have copied it</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {active.length === 0 ? <p className="empty">No tokens yet.</p> : (
        <table className="slots-table">
          <caption className="sr">Active extension tokens</caption>
          <thead><tr><th scope="col">Name</th><th scope="col">Starts with</th><th scope="col">Made</th><th scope="col">Last used</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>
          <tbody>
            {active.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td><td><code>{t.prefix}</code></td><td>{when(t.createdAt)}</td><td>{when(t.lastUsedAt)}</td>
                <td><button className="btn btn-sm" onClick={() => void revoke(t)}>Revoke</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
