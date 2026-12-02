import { createHmac, timingSafeEqual } from "node:crypto";

/** A routine's `text` field holds at most 65,536 characters. */
export const MAX_FIRE_TEXT = 65_536;

/** The proof that a callback is for this request: only someone given the payload (or the secret) can make it. */
export function callbackToken(secret: string, id: string): string {
  return createHmac("sha256", secret).update(`routine-result:${id}`).digest("hex");
}

export function verifyCallbackToken(secret: string, id: string, token: string): boolean {
  const want = Buffer.from(callbackToken(secret, id));
  const got = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

export interface FirePayload {
  id: string;
  token: string;
  callbackUrl: string;
  system?: string;
  prompt: string;
}

/** The text sent to the routine: the task, and where and how to send the answer back. */
export function buildFireText(p: FirePayload): string {
  const text = JSON.stringify({ id: p.id, token: p.token, callbackUrl: p.callbackUrl, ...(p.system ? { system: p.system } : {}), prompt: p.prompt });
  if (text.length > MAX_FIRE_TEXT) throw new Error(`the task is too long for one routine call (${text.length} characters, the limit is ${MAX_FIRE_TEXT})`);
  return text;
}
