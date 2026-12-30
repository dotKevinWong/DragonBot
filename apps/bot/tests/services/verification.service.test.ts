import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VerificationService } from "../../src/services/verification.service.js";
import type { VerificationRepository } from "../../src/repositories/verification.repository.js";
import type { GuildRepository } from "../../src/repositories/guild.repository.js";
import type { UserRepository } from "../../src/repositories/user.repository.js";
import { UserService } from "../../src/services/user.service.js";
import type { EmailService } from "../../src/lib/email.js";
import { AppError, ErrorCode } from "../../src/types/errors.js";

const MINUTE_MS = 60_000;

interface Row {
  id: string;
  discordId: string;
  guildId: string;
  email: string;
  code: string;
  expiresAt: Date;
}

/** The service over in-memory tables. `sent` lists the emails, oldest first. */
function setup() {
  const rows: Row[] = [];
  const users = new Map<string, { isVerified: boolean; email?: string }>();
  const sent: { to: string; code: string; guildName: string }[] = [];
  let nextId = 1;
  const verificationRepo = {
    create: vi.fn(async (data: Omit<Row, "id">) => {
      const row = { id: `v${nextId++}`, ...data };
      rows.push(row);
      return row;
    }),
    findByDiscordIdAndGuild: vi.fn(
      async (discordId: string, guildId: string) =>
        rows.find((r) => r.discordId === discordId && r.guildId === guildId) ?? null,
    ),
    deleteByDiscordIdAndGuild: vi.fn(async (discordId: string, guildId: string) => {
      const kept = rows.filter((r) => r.discordId !== discordId || r.guildId !== guildId);
      rows.splice(0, rows.length, ...kept);
    }),
    deleteExpired: vi.fn(async (now: Date) => {
      const kept = rows.filter((r) => r.expiresAt >= now);
      return rows.splice(0, rows.length, ...kept).length - kept.length;
    }),
  };
  const guildRepo = {
    findByGuildId: vi.fn(async (guildId: string) => (guildId === "g1" ? { guildName: "Server One" } : null)),
  };
  const userRepo = {
    upsert: vi.fn(async (id: string) => {
      if (!users.has(id)) users.set(id, { isVerified: false });
      return users.get(id);
    }),
    findByDiscordId: vi.fn(async (id: string) => users.get(id) ?? null),
    markVerified: vi.fn(async (id: string, email: string) => {
      users.set(id, { isVerified: true, email });
      return users.get(id);
    }),
  };
  const emailService = {
    sendVerificationEmail: vi.fn(async (to: string, code: string, guildName: string) => {
      sent.push({ to, code, guildName });
    }),
  };
  const userService = new UserService(userRepo as unknown as UserRepository);
  const service = new VerificationService(
    verificationRepo as unknown as VerificationRepository,
    guildRepo as unknown as GuildRepository,
    userRepo as unknown as UserRepository,
    userService,
    emailService as unknown as EmailService,
  );
  return { service, userService, rows, users, sent, verificationRepo, userRepo, emailService };
}

async function appErrorOf(promise: Promise<unknown>): Promise<AppError> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  return err as AppError;
}

/** A six-character code that is not `code`. */
function wrong(code: string): string {
  return code === "000000" ? "111111" : "000000";
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
});
afterEach(() => void vi.useRealTimers());

describe("initiateVerification", () => {
  it("stores a six-character code for 30 minutes and emails it", async () => {
    const { service, rows, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      discordId: "u1",
      guildId: "g1",
      email: "abc123@drexel.edu",
      code: expect.stringMatching(/^[0-9A-F]{6}$/),
      expiresAt: new Date("2026-12-30T12:30:00Z"),
    });
    expect(sent).toEqual([{ to: "abc123@drexel.edu", code: rows[0]!.code, guildName: "Server One" }]);
  });

  it("names a server without a settings row generically", async () => {
    const { service, sent } = setup();
    await service.initiateVerification("g2", "u1", "abc123@drexel.edu");
    expect(sent[0]!.guildName).toBe("Discord Server");
  });

  it("stores and mails the normalised address", async () => {
    const { service, rows, sent } = setup();
    await service.initiateVerification("g1", "u1", " ABC123@Dragons.Drexel.edu ");
    expect(rows[0]!.email).toBe("abc123@dragons.drexel.edu");
    expect(sent[0]!.to).toBe("abc123@dragons.drexel.edu");
  });

  it.each(["abc123@example.com", "abc123@sub.drexel.edu", "abc123@drexel.edu@example.com", "Name <abc123@drexel.edu>"])(
    "refuses %j without storing or sending anything",
    async (email) => {
      const { service, rows, sent } = setup();
      const err = await appErrorOf(service.initiateVerification("g1", "u1", email));
      expect(err.code).toBe(ErrorCode.INVALID_EMAIL_DOMAIN);
      expect(err.message).toBe("Email must be from one of: drexel.edu, dragons.drexel.edu");
      expect(rows).toEqual([]);
      expect(sent).toEqual([]);
    },
  );

  it("deletes the stored code and passes the error on when the email can't be sent", async () => {
    const { service, rows, emailService } = setup();
    const failure = new AppError(ErrorCode.EMAIL_SEND_FAILED, "We couldn't send the email. Please try again later.");
    emailService.sendVerificationEmail.mockRejectedValueOnce(failure);
    await expect(service.initiateVerification("g1", "u1", "abc123@drexel.edu")).rejects.toBe(failure);
    expect(rows).toEqual([]);
  });

  it("still reports the email failure when the stored code can't be deleted", async () => {
    const { service, verificationRepo, emailService } = setup();
    const failure = new AppError(ErrorCode.EMAIL_SEND_FAILED, "We couldn't send the email. Please try again later.");
    emailService.sendVerificationEmail.mockImplementationOnce(async () => {
      verificationRepo.deleteByDiscordIdAndGuild.mockRejectedValueOnce(new Error("database down"));
      throw failure;
    });
    await expect(service.initiateVerification("g1", "u1", "abc123@drexel.edu")).rejects.toBe(failure);
  });

  it("refuses a user who is already verified", async () => {
    const { service, users, sent } = setup();
    users.set("u1", { isVerified: true });
    const err = await appErrorOf(service.initiateVerification("g1", "u1", "abc123@drexel.edu"));
    expect(err.code).toBe(ErrorCode.ALREADY_VERIFIED);
    expect(sent).toEqual([]);
  });
});

describe("confirmVerification", () => {
  it("marks the user verified with the mailed code, in any letter case, and deletes the code", async () => {
    const { service, rows, users, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    await service.confirmVerification("g1", "u1", sent[0]!.code.toLowerCase());
    expect(users.get("u1")).toEqual({ isVerified: true, email: "abc123@drexel.edu" });
    expect(rows).toEqual([]);
  });

  it("lets a user who was checked before verifying count as verified straight away", async () => {
    const { service, userService, sent } = setup();
    // A join or /ask checks the user first.
    expect(await userService.isVerified("u1")).toBe(false);
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    expect(await userService.isVerified("u1")).toBe(false);
    await service.confirmVerification("g1", "u1", sent[0]!.code);
    expect(await userService.isVerified("u1")).toBe(true);
  });

  it("refuses when no code is pending for that user and server", async () => {
    const { service, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    for (const [guildId, userId] of [["g1", "u2"], ["g2", "u1"]] as const) {
      const err = await appErrorOf(service.confirmVerification(guildId, userId, sent[0]!.code));
      expect(err.code).toBe(ErrorCode.NOT_FOUND);
    }
  });

  it("accepts the code at its expiry time and refuses and deletes it afterwards", async () => {
    const onTime = setup();
    await onTime.service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    vi.advanceTimersByTime(30 * MINUTE_MS);
    await onTime.service.confirmVerification("g1", "u1", onTime.sent[0]!.code);
    expect(onTime.users.get("u1")!.isVerified).toBe(true);

    const late = setup();
    await late.service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    vi.advanceTimersByTime(30 * MINUTE_MS + 1);
    const err = await appErrorOf(late.service.confirmVerification("g1", "u1", late.sent[0]!.code));
    expect(err.code).toBe(ErrorCode.VERIFICATION_EXPIRED);
    expect(late.rows).toEqual([]);
    expect(late.users.get("u1")!.isVerified).toBe(false);
  });

  it("refuses a wrong code and still accepts the right one", async () => {
    const { service, users, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    const code = sent[0]!.code;
    for (const bad of [wrong(code), "", `${code}0`]) {
      const err = await appErrorOf(service.confirmVerification("g1", "u1", bad));
      expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
    }
    expect(users.get("u1")!.isVerified).toBe(false);
    await service.confirmVerification("g1", "u1", code);
    expect(users.get("u1")!.isVerified).toBe(true);
  });
});

describe("limits on requesting a code", () => {
  const start = Date.parse("2026-12-30T12:00:00Z");
  const relative = (ms: number): string => `<t:${Math.ceil(ms / 1000)}:R>`;

  it("allows one code per user per minute, across servers and addresses", async () => {
    const { service, sent } = setup();
    await service.initiateVerification("g1", "u1", "one@drexel.edu");
    const err = await appErrorOf(service.initiateVerification("g2", "u1", "two@drexel.edu"));
    expect(err.code).toBe(ErrorCode.RATE_LIMITED);
    expect(err.message).toBe(`Too many codes requested. You can request another ${relative(start + MINUTE_MS)}.`);
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(MINUTE_MS);
    await service.initiateVerification("g2", "u1", "two@drexel.edu");
    expect(sent).toHaveLength(2);
  });

  it("keeps the pending code when a request is refused", async () => {
    const { service, users, sent } = setup();
    await service.initiateVerification("g1", "u1", "one@drexel.edu");
    await appErrorOf(service.initiateVerification("g1", "u1", "one@drexel.edu"));
    await service.confirmVerification("g1", "u1", sent[0]!.code);
    expect(users.get("u1")!.isVerified).toBe(true);
  });

  it("sends one email when the same user asks twice at once", async () => {
    const { service, rows, sent } = setup();
    const results = await Promise.allSettled([
      service.initiateVerification("g1", "u1", "one@drexel.edu"),
      service.initiateVerification("g1", "u1", "one@drexel.edu"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(sent).toHaveLength(1);
    expect(rows).toHaveLength(1);
  });

  it("allows five codes per user per day", async () => {
    const { service, sent } = setup();
    for (let i = 0; i < 5; i++) {
      await service.initiateVerification("g1", "u1", `user${i}@drexel.edu`);
      vi.advanceTimersByTime(MINUTE_MS);
    }
    const err = await appErrorOf(service.initiateVerification("g1", "u1", "user5@drexel.edu"));
    expect(err.message).toContain(relative(start + 24 * 60 * MINUTE_MS));
    vi.setSystemTime(start + 24 * 60 * MINUTE_MS);
    await service.initiateVerification("g1", "u1", "user5@drexel.edu");
    expect(sent).toHaveLength(6);
  });

  it("allows three codes per mailbox per day, whoever asks and however the address is written", async () => {
    const { service, sent } = setup();
    const spellings = ["abc123@drexel.edu", "ABC123@drexel.edu", "abc123+x@drexel.edu"];
    for (const [i, email] of spellings.entries()) await service.initiateVerification("g1", `u${i}`, email);
    const err = await appErrorOf(service.initiateVerification("g1", "u9", "abc123+y@drexel.edu"));
    expect(err.code).toBe(ErrorCode.RATE_LIMITED);
    await service.initiateVerification("g1", "u9", "other@drexel.edu");
    expect(sent).toHaveLength(4);
  });

  it("does not count refused addresses", async () => {
    const { service, sent } = setup();
    await appErrorOf(service.initiateVerification("g1", "u1", "abc123@example.com"));
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    expect(sent).toHaveLength(1);
  });

  it("does not count failed sends toward the daily limits, but keeps the one-minute wait", async () => {
    const { service, sent, emailService } = setup();
    for (let i = 0; i < 6; i++) {
      emailService.sendVerificationEmail.mockRejectedValueOnce(new Error("no mail"));
      await expect(service.initiateVerification("g1", "u1", "abc123@drexel.edu")).rejects.toThrow("no mail");
      const err = await appErrorOf(service.initiateVerification("g1", "u1", "abc123@drexel.edu"));
      expect(err.code).toBe(ErrorCode.RATE_LIMITED);
      vi.advanceTimersByTime(MINUTE_MS);
    }
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    expect(sent).toHaveLength(1);
  });
});

describe("limit on wrong codes", () => {
  it("accepts the right code after four wrong ones", async () => {
    const { service, users, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    const code = sent[0]!.code;
    for (let i = 0; i < 4; i++) await appErrorOf(service.confirmVerification("g1", "u1", wrong(code)));
    await service.confirmVerification("g1", "u1", code);
    expect(users.get("u1")!.isVerified).toBe(true);
  });

  it("deletes the code at the fifth wrong one and asks for a new request", async () => {
    const { service, rows, users, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    const code = sent[0]!.code;
    for (let i = 0; i < 4; i++) await appErrorOf(service.confirmVerification("g1", "u1", wrong(code)));
    const fifth = await appErrorOf(service.confirmVerification("g1", "u1", wrong(code)));
    expect(fifth.code).toBe(ErrorCode.RATE_LIMITED);
    expect(fifth.message).toBe("Too many wrong codes. Request a new one with `/verify email`.");
    expect(rows).toEqual([]);
    const after = await appErrorOf(service.confirmVerification("g1", "u1", code));
    expect(after.code).toBe(ErrorCode.NOT_FOUND);
    expect(users.get("u1")!.isVerified).toBe(false);
  });

  it("refuses the right code after five wrong ones even if the stored code is still there", async () => {
    const { service, users, sent, verificationRepo } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    const code = sent[0]!.code;
    verificationRepo.deleteByDiscordIdAndGuild.mockRejectedValueOnce(new Error("database down"));
    const tries = [1, 2, 3, 4, 5].map(() => service.confirmVerification("g1", "u1", wrong(code)));
    await Promise.allSettled([...tries, service.confirmVerification("g1", "u1", code)]);
    expect(users.get("u1")!.isVerified).toBe(false);
  });

  it("starts again with a new code", async () => {
    const { service, users, sent } = setup();
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    for (let i = 0; i < 4; i++) await appErrorOf(service.confirmVerification("g1", "u1", wrong(sent[0]!.code)));
    vi.advanceTimersByTime(MINUTE_MS);
    await service.initiateVerification("g1", "u1", "abc123@drexel.edu");
    const code = sent[1]!.code;
    const err = await appErrorOf(service.confirmVerification("g1", "u1", wrong(code)));
    expect(err.code).toBe(ErrorCode.VALIDATION_ERROR);
    await service.confirmVerification("g1", "u1", code);
    expect(users.get("u1")!.isVerified).toBe(true);
  });
});

describe("deleteExpired", () => {
  it("removes expired codes, keeps live ones and returns the number removed", async () => {
    const { service, rows } = setup();
    await service.initiateVerification("g1", "u1", "one@drexel.edu");
    vi.advanceTimersByTime(20 * MINUTE_MS);
    await service.initiateVerification("g1", "u2", "two@drexel.edu");
    vi.advanceTimersByTime(10 * MINUTE_MS + 1);
    expect(await service.deleteExpired()).toBe(1);
    expect(rows.map((r) => r.discordId)).toEqual(["u2"]);
    expect(await service.deleteExpired()).toBe(0);
  });
});
