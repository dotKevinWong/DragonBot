import { afterEach, describe, expect, it, vi } from "vitest";
import { UserService } from "../../src/services/user.service.js";
import type { UserRepository } from "../../src/repositories/user.repository.js";
import { AppError, ErrorCode } from "../../src/types/errors.js";

type User = { isVerified: boolean; isProfileDisabled?: boolean };

function setup(initial: Record<string, User> = {}) {
  const users = new Map<string, User>(Object.entries(initial));
  const repo = {
    findByDiscordId: vi.fn(async (id: string) => users.get(id) ?? null),
    upsert: vi.fn(async (id: string) => {
      if (!users.has(id)) users.set(id, { isVerified: false });
      return users.get(id);
    }),
    markVerified: vi.fn(async (id: string, _email: string) => {
      const user = users.get(id);
      if (user) user.isVerified = true;
      return user ?? null;
    }),
    markBanned: vi.fn(async (_id: string, _guildId: string) => null),
  };
  return { service: new UserService(repo as unknown as UserRepository), users, repo };
}

afterEach(() => void vi.useRealTimers());

describe("isVerified", () => {
  it("is false for an unknown or unverified user, and reads again each time", async () => {
    const { service, repo } = setup({ u1: { isVerified: false } });
    for (const id of ["u1", "u1", "nobody"]) expect(await service.isVerified(id)).toBe(false);
    expect(repo.findByDiscordId).toHaveBeenCalledTimes(3);
  });

  it("sees a user verified since the last check", async () => {
    const { service, users } = setup({ u1: { isVerified: false } });
    expect(await service.isVerified("u1")).toBe(false);
    users.set("u1", { isVerified: true });
    expect(await service.isVerified("u1")).toBe(true);
  });

  it("caches a verified user for 24 hours", async () => {
    vi.useFakeTimers();
    const { service, repo } = setup({ u1: { isVerified: true } });
    expect(await service.isVerified("u1")).toBe(true);
    expect(await service.isVerified("u1")).toBe(true);
    expect(repo.findByDiscordId).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
    expect(await service.isVerified("u1")).toBe(true);
    expect(repo.findByDiscordId).toHaveBeenCalledTimes(2);
  });
});

describe("markVerified", () => {
  it("creates the user when needed and answers later checks from the cache", async () => {
    const { service, repo } = setup();
    await service.markVerified("u1", "abc123@drexel.edu");
    expect(repo.markVerified).toHaveBeenCalledWith("u1", "abc123@drexel.edu");
    expect(await service.isVerified("u1")).toBe(true);
    expect(repo.findByDiscordId).not.toHaveBeenCalled();
  });

  it("caches nothing when the write fails", async () => {
    const { service, repo } = setup();
    repo.markVerified.mockRejectedValueOnce(new Error("database down"));
    await expect(service.markVerified("u1", "abc123@drexel.edu")).rejects.toThrow("database down");
    expect(await service.isVerified("u1")).toBe(false);
  });
});

describe("getProfile", () => {
  it("returns the user, and refuses a missing or disabled profile", async () => {
    const { service, users } = setup({ u1: { isVerified: true }, off: { isVerified: true, isProfileDisabled: true } });
    expect(await service.getProfile("u1")).toBe(users.get("u1"));
    for (const [id, code] of [["nobody", ErrorCode.PROFILE_NOT_FOUND], ["off", ErrorCode.PROFILE_DISABLED]] as const) {
      const err = await service.getProfile(id).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe(code);
    }
  });
});
