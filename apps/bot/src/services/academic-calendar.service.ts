import type { DeadlineCategory } from "@dragonbot/db";
import type { Logger } from "pino";
import type { AcademicDatesRepository } from "../repositories/academic-dates.repository.js";
import { dateKey, mergePartsOfTerm, parseCalendarPage, type AcademicDate, type CalendarPage } from "../utils/academic-calendar-page.js";
import { addDays, easternClock } from "../utils/eastern-date.js";
import { fetchText } from "../utils/fetch-text.js";

/** Drexel's calendar of the current academic year. It links to the page of the next one. */
export const CALENDAR_URL = "https://drexel.edu/provost/policies-calendars/academic-calendars/";

/** Dates of a page that wasn't read for longer are never posted, unless the page has moved on to a later year. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ListedDate extends AcademicDate {
  sourceUrl: string;
}

export interface CalendarSource {
  url: string;
  /** When the page was read successfully. Null when it never was. After a restart, it may have been read again since. */
  readAt: Date | null;
}

export interface Reminders {
  /** What has its last day tomorrow. */
  tomorrow: ListedDate[];
  /** The other dates of the seven days from today. Empty except for the weekly post. */
  week: ListedDate[];
}

/**
 * The years, such as "2026-2027", if this is the address under which the dates of a year are kept that the main page no
 * longer shows. It opens the main page.
 */
export function pastYearsOf(url: string): string | null {
  return url.startsWith(`${CALENDAR_URL}#`) ? url.slice(CALENDAR_URL.length + 1) : null;
}

/**
 * The year in which the academic year of a page began. It goes by the date in the middle, so a page without its first
 * months or with one odd date isn't taken for another year.
 */
function academicYear(dates: AcademicDate[]): number | null {
  const middle = dates.map((date) => date.startDate).sort()[Math.floor(dates.length / 2)];
  if (!middle) return null;
  const [year, month] = middle.split("-").map(Number) as [number, number];
  return month >= 9 ? year : year - 1;
}

/** The same text for the same dates, in any order. */
const fingerprint = (dates: AcademicDate[]): string =>
  JSON.stringify(dates.map((d) => JSON.stringify([d.term, d.startDate, d.endDate, d.partOfTerm, d.event, d.category])).sort());

const mainFirst = (urls: string[]): string[] => urls.sort((a, b) => Number(b === CALENDAR_URL) - Number(a === CALENDAR_URL));

/** Drexel's academic dates, read from its website once a day, stored in `academic_dates` and served from memory. */
export class AcademicCalendarService {
  private pages = new Map<string, { dates: AcademicDate[]; readAt: Date }>();
  private isLoaded = false;

  constructor(
    private repo: AcademicDatesRepository,
    private logger: Logger,
    private fetchPage: (url: string) => Promise<string> = fetchText,
  ) {}

  /** Takes the stored dates into memory. */
  async load(): Promise<void> {
    const rows = await this.repo.findAll();
    this.pages.clear();
    for (const { sourceUrl, createdAt, ...date } of rows) {
      const page = this.pages.get(sourceUrl) ?? { dates: [], readAt: createdAt };
      page.dates.push(date);
      // The table has no time of the last read, so until the next one this is when the page was read and had changed
      if (createdAt > page.readAt) page.readAt = createdAt;
      this.pages.set(sourceUrl, page);
    }
    this.isLoaded = true;
  }

  /**
   * Reads the website, unless that already worked today (Eastern). Never throws: a page that can't be read or trusted
   * is logged and keeps the dates it had, and the next check tries again if it was the current year's.
   */
  async refresh(now: Date = new Date()): Promise<void> {
    try {
      if (!this.isLoaded) await this.load();
      const lastRead = this.pages.get(CALENDAR_URL)?.readAt;
      if (lastRead && easternClock(lastRead).date === easternClock(now).date) return;

      const { dates, year, nextYearUrl } = await this.read(CALENDAR_URL);
      const today = easternClock(now).date;
      await this.keepPastYear(dates, today);
      await this.store(CALENDAR_URL, dates, now);
      for (const [url, page] of [...this.pages]) {
        if (url === CALENDAR_URL || url === nextYearUrl) continue;
        const pastYears = pastYearsOf(url);
        if (pastYears && Number(pastYears.slice(0, 4)) < (academicYear(dates) ?? 0)) {
          const left = page.dates.filter((date) => date.endDate >= today);
          if (left.length > 0) {
            await this.store(url, left, page.readAt);
            continue;
          }
        }
        // Such as next year's page once its year has begun. Nothing would correct its dates any more.
        await this.repo.replaceSource(url, []);
        this.pages.delete(url);
      }
      if (nextYearUrl) await this.refreshNextYear(nextYearUrl, year + 1, now);
    } catch (err) {
      this.logger.error({ err, url: CALENDAR_URL }, "Couldn't update the academic calendar, so the stored dates stay");
    }
  }

  /**
   * When the main page has moved on to a later year than the stored one, stores what isn't over of the year before under
   * its own address. These dates can't be read again. `dates` are the new year's, which has some of them too.
   */
  private async keepPastYear(dates: AcademicDate[], today: string): Promise<void> {
    const stored = this.pages.get(CALENDAR_URL);
    const year = academicYear(stored?.dates ?? []);
    if (!stored || year === null || year >= (academicYear(dates) ?? 0)) return;
    const shown = new Set(dates.map(dateKey));
    const left = stored.dates.filter((date) => date.endDate >= today && !shown.has(dateKey(date)));
    if (left.length > 0) await this.store(`${CALENDAR_URL}#${year}-${year + 1}`, left, stored.readAt);
  }

  private async refreshNextYear(url: string, year: number, now: Date): Promise<void> {
    try {
      const page = await this.read(url);
      if (page.year !== year) throw new Error(`Expected the calendar of ${year}, found the one of ${page.year}`);
      await this.store(url, page.dates, now);
    } catch (err) {
      this.logger.error({ err, url }, "Couldn't update next year's academic calendar, so its stored dates stay");
    }
  }

  private async read(url: string): Promise<CalendarPage> {
    const page = parseCalendarPage(await this.fetchPage(url), url);
    if (Object.keys(page.rejected).length > 0) {
      this.logger.warn({ url, rejected: page.rejected }, "Left out rows of the academic calendar");
    }
    return page;
  }

  /** Writes only when something changed. */
  private async store(url: string, dates: AcademicDate[], readAt: Date): Promise<void> {
    if (fingerprint(this.pages.get(url)?.dates ?? []) !== fingerprint(dates)) {
      await this.repo.replaceSource(url, dates, readAt);
      this.logger.info({ url, dates: dates.length }, "Academic calendar updated");
    }
    this.pages.set(url, { dates, readAt });
  }

  /** The dates that aren't over on `today`, soonest first. What two pages both have comes once, from the current year's. */
  upcoming(today: string): ListedDate[] {
    return this.listed(today, [...this.pages.keys()]);
  }

  private listed(today: string, urls: string[]): ListedDate[] {
    const dates = mainFirst(urls).flatMap((sourceUrl) => this.pages.get(sourceUrl)!.dates.map((date) => ({ ...date, sourceUrl })));
    const byDate = ({ startDate, endDate }: AcademicDate): string => `${startDate} ${endDate}`;
    return mergePartsOfTerm(dates.filter((date) => date.endDate >= today)).sort((a, b) =>
      byDate(a) < byDate(b) ? -1 : byDate(a) > byDate(b) ? 1 : 0,
    );
  }

  /**
   * What to post on `today`. `isWeekly` adds the dates of the seven days from today, with what is still running.
   * Without the dates of next year's page while that one is out of date. Check `isFresh([])` for the current year's.
   */
  remindersFor(today: string, categories: readonly DeadlineCategory[], isWeekly: boolean, now: Date = new Date()): Reminders {
    const urls = [...this.pages.keys()].filter((url) => url === CALENDAR_URL || this.isCurrent(url, now));
    const dates = this.listed(today, urls).filter((date) => categories.includes(date.category));
    const tomorrow = dates.filter((date) => date.startDate === addDays(today, 1) && /^last day\b/i.test(date.event));
    const week = isWeekly ? dates.filter((date) => date.startDate <= addDays(today, 6) && !tomorrow.includes(date)) : [];
    return { tomorrow, week };
  }

  /** The pages these dates come from, with the main page if it was one of a past year. The main page for none. */
  sourcesOf(dates: ListedDate[]): CalendarSource[] {
    const urls = new Set(dates.map((date) => date.sourceUrl));
    if (urls.size === 0 || [...urls].some(pastYearsOf)) urls.add(CALENDAR_URL);
    return mainFirst([...urls]).map((url) => ({ url, readAt: this.pages.get(url)?.readAt ?? null }));
  }

  /**
   * Whether the current year's page and the pages of these dates were all read in the last seven days. The kept dates of a
   * past year always count as fresh.
   */
  isFresh(dates: ListedDate[], now: Date = new Date()): boolean {
    return [CALENDAR_URL, ...dates.map((date) => date.sourceUrl)].every((url) => this.isCurrent(url, now));
  }

  private isCurrent(url: string, now: Date): boolean {
    if (pastYearsOf(url)) return true;
    const page = this.pages.get(url);
    return page !== undefined && now.getTime() - page.readAt.getTime() <= MAX_AGE_MS;
  }
}
