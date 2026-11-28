import { HttpError } from "../lib/security";
import { LoginThrottle } from "./throttle";

const g = globalThis as unknown as { __loginThrottle?: LoginThrottle };

/** One shared counter for every place a password is checked (login and change-password). Survives hot reloads. */
export const loginThrottle: LoginThrottle = (g.__loginThrottle ??= new LoginThrottle());

/** Refuse with a 429 while the lockout is on. */
export function assertNotLocked(): void {
  const wait = loginThrottle.waitSeconds();
  if (wait > 0) throw new HttpError(429, `Too many wrong passwords. Try again in ${wait} second${wait === 1 ? "" : "s"}.`);
}
