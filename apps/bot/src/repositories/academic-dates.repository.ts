import { eq } from "drizzle-orm";
import type { DrizzleClient } from "@dragonbot/db";
import { academicDates } from "@dragonbot/db";
import type { AcademicDate } from "../utils/academic-calendar-page.js";

export interface StoredAcademicDate extends AcademicDate {
  sourceUrl: string;
  createdAt: Date;
}

export class AcademicDatesRepository {
  constructor(private db: DrizzleClient) {}

  async findAll(): Promise<StoredAcademicDate[]> {
    return this.db
      .select({
        sourceUrl: academicDates.sourceUrl,
        term: academicDates.term,
        startDate: academicDates.startDate,
        endDate: academicDates.endDate,
        partOfTerm: academicDates.partOfTerm,
        event: academicDates.event,
        category: academicDates.category,
        createdAt: academicDates.createdAt,
      })
      .from(academicDates);
  }

  /** Replaces every date of one page, all or none. `readAt` is when the page was read. */
  async replaceSource(sourceUrl: string, dates: AcademicDate[], readAt: Date = new Date()): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(academicDates).where(eq(academicDates.sourceUrl, sourceUrl));
      if (dates.length > 0) await tx.insert(academicDates).values(dates.map((date) => ({ ...date, sourceUrl, createdAt: readAt })));
    });
  }
}
