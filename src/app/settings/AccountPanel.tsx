"use client";

import { useState } from "react";
import { MIN_PASSWORD } from "../../auth/rules";
import { sendJson } from "../../lib/client";
import { LogoutButton } from "../LogoutButton";

/** Change the password, or log out of this browser. */
export function AccountPanel() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setMessage("");
    if (next !== confirm) return setError("The two new passwords are not the same.");
    setBusy(true);
    try {
      await sendJson("POST", "/api/auth/password", { current, next, confirm });
      setCurrent(""); setNext(""); setConfirm("");
      setMessage("Password changed. Other browsers have been logged out.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="acct-h">
      <h2 id="acct-h" className="section">Account</h2>
      <form className="form" onSubmit={submit} noValidate>
        <label className="field"><span>Current password</span>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required maxLength={200} /></label>
        <label className="field"><span>New password</span>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required maxLength={200} />
          <small>At least {MIN_PASSWORD} characters.</small></label>
        <label className="field"><span>New password again</span>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required maxLength={200} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p className="hint" role="status">{message}</p>}
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" type="submit" disabled={busy || !current || !next || !confirm}>Change password</button>
          <LogoutButton />
        </div>
      </form>
    </section>
  );
}
