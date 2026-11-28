"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "../lib/client";

/** Log out of this browser, then go to the landing page. */
export function LogoutButton({ className = "btn btn-sm" }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const out = async () => {
    setBusy(true);
    try { await sendJson("POST", "/api/auth/logout"); } finally { router.push("/"); router.refresh(); }
  };
  return <button type="button" className={className} onClick={() => void out()} disabled={busy}>Log out</button>;
}
