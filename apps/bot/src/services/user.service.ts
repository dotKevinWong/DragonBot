import type { UserRepository } from "../repositories/user.repository.js";
import { AppError, ErrorCode } from "../types/errors.js";
import { TTLCache } from "../utils/cache.js";

export class UserService {
  // Verified users only, for 24h: /ask and joins check often. "Not verified" is never cached, because it can change
  // at any time.
  private verifiedCache = new TTLCache<true>(86400);

  constructor(private repo: UserRepository) {}

  async getProfile(discordId: string) {
    const user = await this.repo.findByDiscordId(discordId);
    if (!user) {
      throw new AppError(ErrorCode.PROFILE_NOT_FOUND, "User profile not found.");
    }
    if (user.isProfileDisabled) {
      throw new AppError(ErrorCode.PROFILE_DISABLED, "This user's profile is hidden.");
    }
    return user;
  }

  async isVerified(discordId: string): Promise<boolean> {
    if (this.verifiedCache.get(discordId)) return true;

    const user = await this.repo.findByDiscordId(discordId);
    const verified = user?.isVerified ?? false;
    if (verified) this.verifiedCache.set(discordId, true);
    return verified;
  }

  /** The only way to mark a user verified: it keeps the cache in step with the database. */
  async markVerified(discordId: string, email: string) {
    // Ensure user exists
    await this.repo.upsert(discordId);
    const result = await this.repo.markVerified(discordId, email);
    // Update cache immediately
    this.verifiedCache.set(discordId, true);
    return result;
  }

  async markBanned(discordId: string, banGuildId: string) {
    await this.repo.upsert(discordId);
    return this.repo.markBanned(discordId, banGuildId);
  }
}
