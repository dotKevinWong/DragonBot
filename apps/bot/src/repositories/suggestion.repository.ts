import type { DrizzleClient } from "@dragonbot/db";
import { suggestions } from "@dragonbot/db";
import { and, desc, eq } from "drizzle-orm";

export class SuggestionRepository {
  constructor(private db: DrizzleClient) {}

  async create(data: {
    guildId: string;
    discordId: string;
    discordUsername: string;
    suggestion: string;
  }) {
    const rows = await this.db.insert(suggestions).values(data).returning();
    return rows[0]!;
  }

  /** The suggestion, or null when there is none with this ID in this server. */
  async findInGuild(guildId: string, id: string) {
    const rows = await this.db
      .select()
      .from(suggestions)
      .where(and(eq(suggestions.id, id), eq(suggestions.guildId, guildId)));
    return rows[0] ?? null;
  }

  /** One member's suggestions in one server, newest first. */
  async findLatestByAuthor(guildId: string, discordId: string, limit: number) {
    return this.db
      .select()
      .from(suggestions)
      .where(and(eq(suggestions.guildId, guildId), eq(suggestions.discordId, discordId)))
      .orderBy(desc(suggestions.createdAt))
      .limit(limit);
  }
}
