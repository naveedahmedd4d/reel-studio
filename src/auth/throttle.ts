/**
 * Slows password guessing: after `max` wrong passwords within `windowMs`, logins are refused for `lockMs`.
 * It lives in memory (one app, one person), so restarting the app clears it. A right password clears it too.
 */
export class LoginThrottle {
  private failures: number[] = [];
  private lockedUntil = 0;

  constructor(private readonly max = 5, private readonly windowMs = 15 * 60_000, private readonly lockMs = 5 * 60_000) {}

  /** Rebuild a throttle from saved state. Missing or damaged state starts clean. */
  static from(state: { failures?: unknown; lockedUntil?: unknown } | null | undefined, max: number, windowMs: number, lockMs: number): LoginThrottle {
    const t = new LoginThrottle(max, windowMs, lockMs);
    if (Array.isArray(state?.failures)) t.failures = state.failures.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
    if (typeof state?.lockedUntil === "number" && Number.isFinite(state.lockedUntil)) t.lockedUntil = state.lockedUntil;
    return t;
  }

  toJSON(): { failures: number[]; lockedUntil: number } {
    return { failures: [...this.failures], lockedUntil: this.lockedUntil };
  }

  /** Seconds to wait before another try, or 0 when a try is allowed. */
  waitSeconds(now = Date.now()): number {
    return now < this.lockedUntil ? Math.ceil((this.lockedUntil - now) / 1000) : 0;
  }

  fail(now = Date.now()): void {
    this.failures = [...this.failures.filter((t) => now - t < this.windowMs), now];
    if (this.failures.length >= this.max) {
      this.lockedUntil = now + this.lockMs;
      this.failures = [];
    }
  }

  reset(): void {
    this.failures = [];
    this.lockedUntil = 0;
  }
}

/** Five wrong passwords lock one visitor; the shared "*" ceiling needs far more, so one attacker cannot lock everyone out for long. */
export function limitsFor(key: string): { max: number; windowMs: number; lockMs: number } {
  return key === "*" ? { max: 40, windowMs: 15 * 60_000, lockMs: 5 * 60_000 } : { max: 5, windowMs: 15 * 60_000, lockMs: 5 * 60_000 };
}
