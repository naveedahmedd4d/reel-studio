"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MIN_PASSWORD } from "../../auth/rules";
import { sendJson } from "../../lib/client";

/** The login form, or (first time only) the create-a-password form. */
export function LoginForm({ mode, next }: { mode: "login" | "setup"; next: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setup = mode === "setup";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (setup && password !== confirm) return setError("The two passwords are not the same.");
    setBusy(true);
    try {
      const res = setup
        ? await sendJson<{ next?: string }>("POST", "/api/auth/setup", { password, confirm })
        : await sendJson<{ next?: string }>("POST", "/api/auth/login", { password, next });
      router.replace(res.next ?? next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      <label className="field">
        <span>{setup ? "New password" : "Password"}</span>
        <input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={setup ? "new-password" : "current-password"} autoFocus required maxLength={200} aria-invalid={!!error} />
        {setup && <small>At least {MIN_PASSWORD} characters. A few random words work well.</small>}
      </label>
      {setup && (
        <label className="field">
          <span>Type it again</span>
          <input type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required maxLength={200} />
        </label>
      )}
      <label className="switch"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>Show password</span></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="btn-row">
        <button className="btn btn-primary" type="submit" disabled={busy || !password}>{busy ? "Please wait…" : setup ? "Create password and enter" : "Log in"}</button>
      </div>
    </form>
  );
}
