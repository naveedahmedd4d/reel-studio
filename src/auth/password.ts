import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

import { MAX_PASSWORD, MIN_PASSWORD } from "./rules";
export { MAX_PASSWORD, MIN_PASSWORD };

const N = 16384, R = 8, P = 1, KEYLEN = 64;

const scrypt = (password: string, salt: Buffer, n: number, r: number, p: number, keylen: number): Promise<Buffer> =>
  new Promise((resolve, reject) => scryptCb(password, salt, keylen, { N: n, r, p }, (err, key) => (err ? reject(err) : resolve(key))));

/** The first thing wrong with a new password, in plain words, or null when it is fine. Spaces are kept as typed. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (password.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  return null;
}

/** `scrypt$N$r$p$salt$hash` (base64). A fresh random salt each time, so the same password never gives the same text. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, N, R, P, KEYLEN);
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

/** True only for the right password. A damaged or unknown stored value is simply false, never an error. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const [nn, rr, pp] = [Number(n), Number(r), Number(p)];
  if (![nn, rr, pp].every(Number.isInteger) || nn < 2 || nn > 2 ** 20) return false;
  const want = Buffer.from(hash, "base64");
  try {
    const got = await scrypt(password, Buffer.from(salt, "base64"), nn, rr, pp, want.length);
    return got.length === want.length && timingSafeEqual(got, want);
  } catch {
    return false;
  }
}
