/**
 * Slows password guessing: after `max` wrong passwords within `windowMs`, logins are refused for `lockMs`.
 * It lives in memory (one app, one person), so restarting the app clears it. A right password clears it too.
 */
export class LoginThrottle {
  private failures: number[] = [];
  private lockedUntil = 0;

  constructor(private readonly max = 5, private readonly windowMs = 15 * 60_000, private readonly lockMs = 5 * 60_000) {}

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
