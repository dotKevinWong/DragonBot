import type { SuggestionRepository } from "../repositories/suggestion.repository.js";
import type { GuildRepository } from "../repositories/guild.repository.js";
import { AppError, ErrorCode } from "../types/errors.js";

export class SuggestionService {
  constructor(
    private suggestionRepo: SuggestionRepository,
    private guildRepo: GuildRepository,
  ) {}

  async create(data: {
    guildId: string;
    discordId: string;
    discordUsername: string;
    suggestion: string;
  }) {
    const guild = await this.guildRepo.findByGuildId(data.guildId);
    if (guild && !guild.isSuggestionsEnabled) {
      throw new AppError(ErrorCode.SUGGESTIONS_DISABLED, "Suggestions are disabled in this server.");
    }
    return this.suggestionRepo.create(data);
  }

  /** The suggestion as it is stored now, or null when there is none with this ID in this server. */
  async findInGuild(guildId: string, id: string) {
    return this.suggestionRepo.findInGuild(guildId, id);
  }

  /** One member's latest suggestions in one server, newest first. Also while suggestions are turned off. */
  async listByAuthor(guildId: string, discordId: string, limit: number) {
    return this.suggestionRepo.findLatestByAuthor(guildId, discordId, limit);
  }
}
