import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageLimiter } from "../../src/utils/cooldown.js";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => void vi.useRealTimers());

describe("UsageLimiter", () => {
  it("is full after the maximum and free again when the window that began with the first use ends", () => {
    const limiter = new UsageLimiter(2, 60);
    expect(limiter.blockedUntil("a")).toBeNull();
    limiter.record("a");
    vi.advanceTimersByTime(40_000);
    expect(limiter.blockedUntil("a")).toBeNull();
    limiter.record("a");
    expect(limiter.blockedUntil("a")).toBe(1_060_000);
    vi.advanceTimersByTime(19_999);
    expect(limiter.blockedUntil("a")).toBe(1_060_000);
    vi.advanceTimersByTime(1);
    expect(limiter.blockedUntil("a")).toBeNull();
    limiter.record("a");
    expect(limiter.blockedUntil("a")).toBeNull();
  });

  it("counts each key on its own", () => {
    const limiter = new UsageLimiter(1, 60);
    limiter.record("a");
    expect(limiter.blockedUntil("a")).not.toBeNull();
    expect(limiter.blockedUntil("b")).toBeNull();
  });

  it("gives a use back, and ignores one that was never recorded or has expired", () => {
    const limiter = new UsageLimiter(1, 60);
    limiter.undo("a");
    limiter.record("a");
    limiter.undo("a");
    expect(limiter.blockedUntil("a")).toBeNull();
    limiter.undo("a");
    limiter.record("a");
    expect(limiter.blockedUntil("a")).not.toBeNull();
    vi.advanceTimersByTime(60_000);
    limiter.undo("a");
    limiter.record("a");
    expect(limiter.blockedUntil("a")).not.toBeNull();
  });
});
