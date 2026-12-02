import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** Secrets kept in the database are sealed with AES-256-GCM using SETTINGS_ENCRYPTION_KEY, which lives only in the environment. */
const MIN_SECRET = 32;
const b64 = (b: Buffer): string => b.toString("base64url");

export function encryptionReady(env: Record<string, string | undefined>): boolean {
  return (env.SETTINGS_ENCRYPTION_KEY ?? "").trim().length >= MIN_SECRET;
}

function keyOf(secret: string): Buffer {
  if (secret.trim().length < MIN_SECRET) throw new Error(`SETTINGS_ENCRYPTION_KEY must be at least ${MIN_SECRET} characters`);
  return Buffer.from(hkdfSync("sha256", secret.trim(), "reel-studio", "settings-v1", 32));
}

export function encryptSecret(secret: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", b64(iv), b64(c.getAuthTag()), b64(ct)].join(".");
}

/** The plain text, or null when the data is damaged or was sealed with a different secret. */
export function decryptSecret(secret: string, sealed: string): string | null {
  try {
    const [v, iv, tag, ct] = sealed.split(".");
    if (v !== "v1" || !iv || !tag || !ct) return null;
    const d = createDecipheriv("aes-256-gcm", keyOf(secret), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
