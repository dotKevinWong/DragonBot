import { eq, sql } from "drizzle-orm";
import type { DrizzleClient } from "@dragonbot/db";
import { userXp } from "@dragonbot/db";
import { LEVEL_THRESHOLDS } from "../utils/xp.js";

export interface XpRow {
  guildId: string;
  discordId: string;
  totalXp: number;
  level: number;
  messageCount: number;
  xpMessageCount: number;
  lastMessageAt: Date | null;
}

/** `add`: the numbers are increments on top of what is stored. `replace`: they become what is stored. */
export type XpWriteMode = "add" | "replace";

const THRESHOLDS_LITERAL = `{${LEVEL_THRESHOLDS.join(",")}}`;

const REPLACE = {
  totalXp: sql`excluded.total_xp`,
  level: sql`excluded.level`,
  messageCount: sql`excluded.message_count`,
  xpMessageCount: sql`excluded.xp_message_count`,
  lastMessageAt: sql`excluded.last_message_at`,
  updatedAt: sql`excluded.updated_at`,
};

const ADD = {
  totalXp: sql`${userXp.totalXp} + excluded.total_xp`,
  // The level of the summed total: width_bucket counts the thresholds at or below it. A stored level is left alone
  // when no XP is added
  level: sql`case when excluded.total_xp = 0 then ${userXp.level}
    else width_bucket(${userXp.totalXp} + excluded.total_xp, ${THRESHOLDS_LITERAL}::int[]) end`,
  messageCount: sql`${userXp.messageCount} + excluded.message_count`,
  xpMessageCount: sql`${userXp.xpMessageCount} + excluded.xp_message_count`,
  lastMessageAt: sql`greatest(${userXp.lastMessageAt}, excluded.last_message_at)`,
  updatedAt: sql`excluded.updated_at`,
};

export class XpRepository {
  constructor(private db: DrizzleClient) {}

  /** Load every XP entry, or one server's. */
  async findAll(guildId?: string): Promise<XpRow[]> {
    return this.db.select({
      guildId: userXp.guildId,
      discordId: userXp.discordId,
      totalXp: userXp.totalXp,
      level: userXp.level,
      messageCount: userXp.messageCount,
      xpMessageCount: userXp.xpMessageCount,
      lastMessageAt: userXp.lastMessageAt,
    }).from(userXp).where(guildId === undefined ? undefined : eq(userXp.guildId, guildId));
  }

  /**
   * Write a batch of entries in one statement. A user without a row gets one with these values in either mode.
   * `writtenAt` identifies the batch: sending the same batch again with the same time changes nothing in rows it has
   * already reached, so a batch whose outcome is unknown can be repeated.
   * Returns the entries it left alone because their row already had that time.
   */
  async batchUpsert(entries: XpRow[], mode: XpWriteMode, writtenAt: Date): Promise<XpRow[]> {
    if (entries.length === 0) return [];

    const written = await this.db
      .insert(userXp)
      .values(entries.map((e) => ({
        guildId: e.guildId,
        discordId: e.discordId,
        totalXp: e.totalXp,
        level: e.level,
        messageCount: e.messageCount,
        xpMessageCount: e.xpMessageCount,
        lastMessageAt: e.lastMessageAt,
        updatedAt: writtenAt,
      })))
      .onConflictDoUpdate({
        target: [userXp.guildId, userXp.discordId],
        set: mode === "add" ? ADD : REPLACE,
        setWhere: sql`${userXp.updatedAt} is distinct from excluded.updated_at`,
      })
      .returning({ guildId: userXp.guildId, discordId: userXp.discordId });
    if (written.length === entries.length) return [];
    const keys = new Set(written.map((r) => `${r.guildId}:${r.discordId}`));
    return entries.filter((e) => !keys.has(`${e.guildId}:${e.discordId}`));
  }
}
