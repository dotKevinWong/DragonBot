import { MONTH_NAMES, type DeadlineCategory } from "@dragonbot/db";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { weekdayOf } from "./eastern-date.js";

// Nobody checks what is read here before it is posted, so anything doubtful is left out, and a page with much of it is refused.

export interface AcademicDate {
  term: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** The start date again for a single day. */
  endDate: string;
  /** Such as "Full Term, Part of Term A". */
  partOfTerm: string;
  event: string;
  category: DeadlineCategory;
}

export interface CalendarPage {
  dates: AcademicDate[];
  /** How many rows were left out, by reason. Dates for faculty and dates to be decided aren't counted. */
  rejected: Record<string, number>;
  /** The year of the earliest date: 2026 for the 2026-2027 calendar. */
  year: number;
  /** The page of the calendar after this one, if this one links to it. */
  nextYearUrl: string | null;
}

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
type Document = DefaultTreeAdapterMap["document"];

const MIN_GOOD_ROWS = 20;
const MAX_REJECTED_SHARE = 0.05;

const HEADERS = ["term", "date", "part of term", "event", "category"] as const;

const CATEGORIES: Record<string, DeadlineCategory | undefined> = {
  "registration dates": "registration",
  "term dates": "term",
  "co-op dates": "coop",
  "graduation dates": "graduation",
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = MONTH_NAMES.map((name) => name.toLowerCase());

const BLOCKS = new Set(["p", "br", "div", "li"]);

/** Drexel hasn't set this date yet. There is nothing to post, and nothing is wrong with the page. */
const UNDECIDED = /^(tbd|tba)$/i;

const NEXT_YEAR_PATH = /\/academic-calendars\/(\d{4})-(\d{4})-academic-calendar\/?$/;

/** Calls `visit` for everything under `root`, in the order of the page. Doesn't go into a node for which it returns false. */
function walk(root: Element | Document, visit: (node: Node) => boolean): void {
  const stack: Node[] = [...root.childNodes].reverse();
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (visit(node) && "childNodes" in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
    }
  }
}

/** Every element with this name on the page. */
function findAll(page: Document, name: string): Element[] {
  const found: Element[] = [];
  walk(page, (node) => {
    if ("tagName" in node && node.tagName === name) found.push(node);
    return true;
  });
  return found;
}

// The next two leave out what is in a table inside `root`, so every part of a page is read once and not again for each
// table around it: the time depends on the size of the page and not on its nesting.

/** The outermost elements with this name under `root`. */
function findOwn(root: Element, name: string): Element[] {
  const found: Element[] = [];
  walk(root, (node) => {
    if (!("tagName" in node)) return false;
    if (node.tagName === name) found.push(node);
    return node.tagName !== name && node.tagName !== "table";
  });
  return found;
}

/** What someone reads in `root`, on one line. */
function textOf(root: Element): string {
  let text = "";
  walk(root, (node) => {
    if (node.nodeName === "#text" && "value" in node) text += node.value;
    if (BLOCKS.has(node.nodeName)) text += " ";
    return node.nodeName !== "table";
  });
  return text.replace(/\s+/g, " ").trim();
}

/** Reads "Monday, January 4, 2027". Returns the reason as `error` if it can't be trusted. */
function parseDay(text: string): { day: string } | { error: string } {
  const match = /^([a-z]+),? ([a-z]+) (\d{1,2}),? (\d{4})$/i.exec(text);
  const weekday = WEEKDAYS.indexOf(match?.[1]!.toLowerCase() ?? "");
  const month = MONTHS.indexOf(match?.[2]!.toLowerCase() ?? "");
  if (!match || weekday === -1 || month === -1) return { error: "unreadable date" };
  const date = new Date(Date.UTC(Number(match[4]), month, Number(match[3])));
  if (date.getUTCMonth() !== month) return { error: "unreadable date" };
  const day = date.toISOString().slice(0, 10);
  return weekdayOf(day) === weekday ? { day } : { error: "weekday doesn't match" };
}

/** A row's date, or the reason to leave the row out. */
function parseRow(cells: string[], columns: number[], width: number): AcademicDate | string {
  if (cells.length !== width) return "wrong number of cells";
  const [term, date, partOfTerm, event, categoryText] = columns.map((column) => cells[column]!) as [string, string, string, string, string];
  if (!term || !partOfTerm || !event) return "empty cell";

  const days = date.split(/\s*[-–—]\s*/);
  if (days.length > 2) return "unreadable date";
  const start = parseDay(days[0]!);
  if ("error" in start) return start.error;
  const end = days.length === 2 ? parseDay(days[1]!) : start;
  if ("error" in end) return end.error;
  if (end.day < start.day) return "end before start";

  const category = CATEGORIES[categoryText.toLowerCase()];
  if (!category) return "unknown category";
  return { term, startDate: start.day, endDate: end.day, partOfTerm, event, category };
}

/** The same for two dates that differ only in part of term. */
export const dateKey = (date: AcademicDate): string =>
  JSON.stringify([date.term, date.startDate, date.endDate, date.event, date.category]);

/** Makes one date of those that differ only in part of term. The first keeps whatever else it holds. */
export function mergePartsOfTerm<T extends AcademicDate>(dates: T[]): T[] {
  const merged = new Map<string, { date: T; parts: Set<string> }>();
  for (const date of dates) {
    const key = dateKey(date);
    const same = merged.get(key) ?? { date, parts: new Set() };
    for (const part of date.partOfTerm.split(/,\s*/)) same.parts.add(part);
    merged.set(key, same);
  }
  // "Full Term" sorts before "Part of Term A"
  return [...merged.values()].map(({ date, parts }) => ({ ...date, partOfTerm: [...parts].sort().join(", ") }));
}

/** The page of the next academic year that `page` links to, on the same site. */
function findNextYearUrl(page: Document, url: string, year: number): string | null {
  for (const link of findAll(page, "a")) {
    const href = link.attrs.find((attr) => attr.name === "href")?.value ?? "";
    if (!URL.canParse(href, url)) continue;
    const target = new URL(href, url);
    const years = NEXT_YEAR_PATH.exec(target.pathname);
    if (target.origin !== new URL(url).origin || !years) continue;
    if (Number(years[1]) === year + 1 && Number(years[2]) === year + 2) return `${target.origin}${target.pathname}`;
  }
  return null;
}

/** Reads a page of Drexel's academic calendar. Throws when the page as a whole can't be trusted. */
export function parseCalendarPage(html: string, url: string): CalendarPage {
  const page = parse(html);
  const calendars = findAll(page, "table").flatMap((table) => {
    const headers = findOwn(table, "th").map((th) => textOf(th).toLowerCase());
    const isCalendar = HEADERS.every((name) => headers.filter((header) => header === name).length === 1);
    return isCalendar ? [{ table, headers }] : [];
  });
  if (calendars.length !== 1) throw new Error(`Found ${calendars.length} tables with the columns of an academic calendar instead of one`);

  const { table, headers } = calendars[0]!;
  if (findOwn(table, "table").length > 0) throw new Error("The calendar has another table in it");
  const columns = HEADERS.map((name) => headers.indexOf(name));
  const rows = findOwn(table, "tr")
    .map((tr) => findOwn(tr, "td").map(textOf))
    .filter((cells) => cells.length > 0 && !UNDECIDED.test(cells[columns[1]!] ?? ""));

  const good: AcademicDate[] = [];
  const rejected: Record<string, number> = {};
  for (const cells of rows) {
    const row = parseRow(cells, columns, headers.length);
    if (typeof row === "string") rejected[row] = (rejected[row] ?? 0) + 1;
    else good.push(row);
  }

  const reasons = Object.entries(rejected).map(([reason, count]) => `${reason}: ${count}`).join(", ") || "none";
  const rejectedCount = rows.length - good.length;
  if (good.length < MIN_GOOD_ROWS) throw new Error(`Only ${good.length} of ${rows.length} rows can be read (${reasons})`);
  if (rejectedCount / rows.length > MAX_REJECTED_SHARE) throw new Error(`${rejectedCount} of ${rows.length} rows rejected (${reasons})`);

  const year = Math.min(...good.map((date) => Number(date.startDate.slice(0, 4))));
  const dates = mergePartsOfTerm(good.filter((date) => !/\bfor faculty\b/i.test(date.event)));
  return { dates, rejected, year, nextYearUrl: findNextYearUrl(page, url, year) };
}
