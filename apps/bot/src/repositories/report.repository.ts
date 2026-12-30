import type { DrizzleClient, ReportStatus } from "@dragonbot/db";
import { reports } from "@dragonbot/db";
import { and, eq, inArray, lt } from "drizzle-orm";

export type ReportRow = typeof reports.$inferSelect;

export class ReportRepository {
  constructor(private db: DrizzleClient) {}

  /** Returns the new row's ID, or null when the member already reported this message. */
  async create(data: {
    guildId: string;
    reporterId: string;
    reportedUserId: string;
    channelId: string;
    messageId: string;
  }): Promise<string | null> {
    const rows = await this.db.insert(reports).values(data).onConflictDoNothing().returning({ id: reports.id });
    return rows[0]?.id ?? null;
  }

  async remove(id: string): Promise<void> {
    await this.db.delete(reports).where(eq(reports.id, id));
  }

  /** The report, or null when there is none with this ID in this server. */
  async findInGuild(guildId: string, id: string): Promise<ReportRow | null> {
    const rows = await this.db
      .select()
      .from(reports)
      .where(and(eq(reports.id, id), eq(reports.guildId, guildId)));
    return rows[0] ?? null;
  }

  /** Changes the status only while it is one of `from`, and returns the changed row. Null when nothing was changed. */
  async changeStatus(
    guildId: string,
    id: string,
    from: ReportStatus[],
    status: ReportStatus,
    handledBy: string,
  ): Promise<ReportRow | null> {
    const rows = await this.db
      .update(reports)
      .set({ status, handledBy })
      .where(and(eq(reports.id, id), eq(reports.guildId, guildId), inArray(reports.status, from)))
      .returning();
    return rows[0] ?? null;
  }

  /** Deletes every report made before `time` and returns how many there were. */
  async deleteBefore(time: Date): Promise<number> {
    const rows = await this.db.delete(reports).where(lt(reports.createdAt, time)).returning({ id: reports.id });
    return rows.length;
  }
}
