import { TTLCache } from "./cache.js";

/**
 * Allows `max` uses per key in a window that starts with the key's first use. In memory, so a restart clears it.
 * Checking and recording are separate, so a caller can check several limits before using any. Do both without an
 * `await` in between.
 */
export class UsageLimiter {
  private readonly windows: TTLCache<{ used: number; endsAt: number }>;
  private readonly windowMs: number;

  constructor(
    private readonly max: number,
    windowSeconds: number,
  ) {
    this.windowMs = windowSeconds * 1000;
    this.windows = new TTLCache(windowSeconds);
  }

  /** When the key can be used again, in epoch milliseconds, or null when it can be used now. */
  blockedUntil(key: string): number | null {
    const window = this.current(key);
    return window && window.used >= this.max ? window.endsAt : null;
  }

  record(key: string): void {
    const window = this.current(key);
    this.windows.set(key, {
      used: (window?.used ?? 0) + 1,
      endsAt: window?.endsAt ?? Date.now() + this.windowMs,
    });
  }

  /** Gives back one recorded use. */
  undo(key: string): void {
    const window = this.current(key);
    if (window && window.used > 0) this.windows.set(key, { ...window, used: window.used - 1 });
  }

  private current(key: string): { used: number; endsAt: number } | undefined {
    const window = this.windows.get(key);
    return window && Date.now() < window.endsAt ? window : undefined;
  }
}
