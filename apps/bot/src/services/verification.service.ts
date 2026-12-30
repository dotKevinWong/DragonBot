import crypto from "node:crypto";
import { mailboxOf } from "@dragonbot/db/contracts";
import type { VerificationRepository } from "../repositories/verification.repository.js";
import type { GuildRepository } from "../repositories/guild.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import type { UserService } from "./user.service.js";
import type { EmailService } from "../lib/email.js";
import { AppError, ErrorCode } from "../types/errors.js";
import { UsageLimiter } from "../utils/cooldown.js";
import { DREXEL_EMAIL_DOMAINS, normalizeDrexelEmail } from "../utils/drexel-email.js";

const DAY_SECONDS = 24 * 60 * 60;
const CODE_LIFETIME_SECONDS = 30 * 60;

export class VerificationService {
  // Limits on requesting a code: per user, one a minute and five a day; per mailbox, three a day from all users.
  private readonly userWait = new UsageLimiter(1, 60);
  private readonly userDaily = new UsageLimiter(5, DAY_SECONDS);
  private readonly mailboxDaily = new UsageLimiter(3, DAY_SECONDS);
  // Wrong entries per stored code. The window outlives the code, so the count never restarts for one.
  private readonly wrongCodes = new UsageLimiter(5, CODE_LIFETIME_SECONDS);

  constructor(
    private verificationRepo: VerificationRepository,
    private guildRepo: GuildRepository,
    private userRepo: UserRepository,
    private userService: UserService,
    private emailService: EmailService,
  ) {}

  async initiateVerification(guildId: string, userId: string, email: string): Promise<void> {
    // Ensure user exists
    await this.userRepo.upsert(userId);

    // Check if already verified
    const user = await this.userRepo.findByDiscordId(userId);
    if (user?.isVerified) {
      throw new AppError(ErrorCode.ALREADY_VERIFIED, "You are already verified.");
    }

    // Get guild settings for guild name in email
    const guild = await this.guildRepo.findByGuildId(guildId);

    const address = normalizeDrexelEmail(email);
    if (!address) {
      throw new AppError(
        ErrorCode.INVALID_EMAIL_DOMAIN,
        `Email must be from one of: ${DREXEL_EMAIL_DOMAINS.join(", ")}`,
      );
    }

    const mailbox = mailboxOf(address);
    this.useRequest(userId, mailbox);

    try {
      // Delete any existing verification for this user+guild
      await this.verificationRepo.deleteByDiscordIdAndGuild(userId, guildId);

      // Generate 6-character alphanumeric code
      const code = crypto.randomBytes(3).toString("hex").toUpperCase();
      const expiresAt = new Date(Date.now() + CODE_LIFETIME_SECONDS * 1000);

      await this.verificationRepo.create({
        discordId: userId,
        guildId,
        email: address,
        code,
        expiresAt,
      });

      // Send verification email
      const guildName = guild?.guildName ?? "Discord Server";
      await this.emailService.sendVerificationEmail(address, code, guildName);
    } catch (err) {
      // No email went out, so only the one-minute wait still counts.
      this.userDaily.undo(userId);
      this.mailboxDaily.undo(mailbox);
      // Nobody received this code. If deleting it fails too, it still expires, and the first failure is the one to report.
      await this.verificationRepo.deleteByDiscordIdAndGuild(userId, guildId).catch(() => {});
      throw err;
    }
  }

  /** Counts one code request, or throws when the user or the mailbox has reached a limit. */
  private useRequest(userId: string, mailbox: string): void {
    const blockedUntil = Math.max(
      this.userWait.blockedUntil(userId) ?? 0,
      this.userDaily.blockedUntil(userId) ?? 0,
      this.mailboxDaily.blockedUntil(mailbox) ?? 0,
    );
    if (blockedUntil > 0) {
      throw new AppError(
        ErrorCode.RATE_LIMITED,
        `Too many codes requested. You can request another <t:${Math.ceil(blockedUntil / 1000)}:R>.`,
      );
    }
    this.userWait.record(userId);
    this.userDaily.record(userId);
    this.mailboxDaily.record(mailbox);
  }

  async confirmVerification(guildId: string, userId: string, code: string): Promise<void> {
    const verification = await this.verificationRepo.findByDiscordIdAndGuild(userId, guildId);

    if (!verification) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        "No pending verification found. Use `/verify email` first.",
      );
    }

    if (new Date() > verification.expiresAt) {
      await this.verificationRepo.deleteByDiscordIdAndGuild(userId, guildId);
      throw new AppError(
        ErrorCode.VERIFICATION_EXPIRED,
        "Your verification code has expired. Please request a new one.",
      );
    }

    const expected = Buffer.from(verification.code);
    const received = Buffer.from(code.toUpperCase());
    const isMatch = expected.length === received.length && crypto.timingSafeEqual(expected, received);
    // Counted per stored code. The count is checked for a match too, so it holds even when a delete is late or fails.
    if (!isMatch) this.wrongCodes.record(verification.id);
    if (this.wrongCodes.blockedUntil(verification.id) !== null) {
      await this.verificationRepo.deleteByDiscordIdAndGuild(userId, guildId);
      throw new AppError(ErrorCode.RATE_LIMITED, "Too many wrong codes. Request a new one with `/verify email`.");
    }
    if (!isMatch) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, "Invalid verification code.");
    }

    // Mark user as verified
    await this.userService.markVerified(userId, verification.email);

    // Clean up
    await this.verificationRepo.deleteByDiscordIdAndGuild(userId, guildId);
  }

  /** Deletes codes nobody used in time, with the addresses stored beside them. Returns how many. */
  async deleteExpired(): Promise<number> {
    return this.verificationRepo.deleteExpired(new Date());
  }
}
