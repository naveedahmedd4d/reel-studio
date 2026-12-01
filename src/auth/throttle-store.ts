import { LoginThrottle, limitsFor } from "./throttle";

/** Where wrong-password counts are kept. One counter per key. */
export interface ThrottleStore {
  /** Seconds to wait before another try for this key, or 0. */
  waitSeconds(key: string): Promise<number>;
  fail(key: string): Promise<void>;
  reset(key: string): Promise<void>;
}

/** In this process's memory: right for one app on one machine (restarting clears it). */
export class MemoryThrottleStore implements ThrottleStore {
  private readonly map = new Map<string, LoginThrottle>();
  constructor(private readonly now: () => number = Date.now) {}

  private get(key: string): LoginThrottle {
    let t = this.map.get(key);
    if (!t) {
      const l = limitsFor(key);
      t = new LoginThrottle(l.max, l.windowMs, l.lockMs);
      this.map.set(key, t);
    }
    return t;
  }

  async waitSeconds(key: string): Promise<number> { return this.get(key).waitSeconds(this.now()); }
  async fail(key: string): Promise<void> { this.get(key).fail(this.now()); }
  async reset(key: string): Promise<void> { this.map.delete(key); }
}
