import { describe, expect, it } from "vitest";
import { mergePartsOfTerm, parseCalendarPage } from "../../src/utils/academic-calendar-page.js";
import { fixture } from "../helpers/fixtures.js";

const URL_NOW = "https://drexel.edu/provost/policies-calendars/academic-calendars/";
const URL_NEXT = "https://drexel.edu/provost/policies-calendars/academic-calendars/2027-2028-academic-calendar";

const DEPTH = 5_000;

interface Row { term?: string; date?: string; part?: string; event?: string; category?: string }

const HEADERS = ["Term", "Date", "Part of Term", "Event", "Category"];
const cells = (row: Row, i: number): string[] => [
  row.term ?? "Winter Quarter", row.date ?? "Monday, January 4, 2027", row.part ?? "Full Term", row.event ?? `Event ${i}`, row.category ?? "Term Dates",
];
/** A page with 40 good rows, then `rows`. */
function page(rows: Row[] = [], options: { headers?: string[]; good?: number; after?: string } = {}): string {
  const all = [...Array.from({ length: options.good ?? 40 }, (): Row => ({})), ...rows];
  const headers = options.headers ?? HEADERS;
  return `<html><body><table><thead><tr>${headers.map((h) => `<th role=columnheader> ${h} </th>`).join("")}</tr></thead><tbody>${all
    .map((row, i) => `<tr>${cells(row, i).map((c) => `<td> ${c} </td>`).join("")}</tr>`)
    .join("")}</tbody></table>${options.after ?? ""}</body></html>`;
}
const parse = (html: string) => parseCalendarPage(html, URL_NOW);

describe("Drexel's pages", () => {
  it("reads this year's, without the faculty's dates", () => {
    const { dates, rejected, year, nextYearUrl } = parseCalendarPage(fixture("academic-calendar-2026.html"), URL_NOW);
    expect(dates).toHaveLength(22);
    expect(rejected).toEqual({});
    expect(year).toBe(2026);
    expect(nextYearUrl).toBe(URL_NEXT);
    expect(dates.filter((d) => /faculty/i.test(d.event))).toEqual([]);
    expect(dates).toContainEqual({
      term: "Fall Quarter", startDate: "2026-12-14", endDate: "2027-01-03", partOfTerm: "Full Term, Part of Term A, Part of Term B",
      event: "Winter Break (Co-op students check with your employer)", category: "term",
    });
    expect(dates).toContainEqual({
      term: "Winter Quarter", startDate: "2027-01-08", endDate: "2027-01-08", partOfTerm: "Full Term",
      event: "Last Day to Add/Drop Co-op Employment with Co-op Advisor Assistance (Request by 5 p.m. ET)", category: "coop",
    });
  });

  it("reads next year's, which has a date to be decided and two dates without a comma", () => {
    const { dates, rejected, year, nextYearUrl } = parseCalendarPage(fixture("academic-calendar-2027.html"), URL_NEXT);
    expect(dates).toHaveLength(20);
    expect(rejected).toEqual({});
    expect(year).toBe(2027);
    expect(nextYearUrl).toBeNull();
    expect(dates).toContainEqual(expect.objectContaining({ startDate: "2028-02-18", category: "coop" }));
    expect(dates).toContainEqual(expect.objectContaining({ startDate: "2028-08-14", endDate: "2028-08-20" }));
    // Two rows of the page, one per part of term
    expect(dates.filter((d) => d.startDate === "2028-07-17")).toEqual([expect.objectContaining({ partOfTerm: "Full Term, Part of Term B" })]);
  });
});

describe("rows that are left out", () => {
  it.each<[string, Row, string]>([
    ["a weekday that doesn't match", { date: "Tuesday, January 4, 2027" }, "weekday doesn't match"],
    ["a wrong weekday at the end of a range", { date: "Monday, January 4, 2027 - Monday, January 5, 2027" }, "weekday doesn't match"],
    ["the right weekday of another year", { date: "Monday, January 4, 2026" }, "weekday doesn't match"],
    ["a date without a day", { date: "Soon" }, "unreadable date"],
    ["a date without its weekday", { date: "January 4, 2027" }, "unreadable date"],
    ["a day that doesn't exist", { date: "Tuesday, February 30, 2027" }, "unreadable date"],
    ["three dates", { date: "Monday, January 4, 2027 - Tuesday, January 5, 2027 - Wednesday, January 6, 2027" }, "unreadable date"],
    ["an end before its start", { date: "Tuesday, January 5, 2027 - Monday, January 4, 2027" }, "end before start"],
    ["an unknown category", { category: "Other Dates" }, "unknown category"],
    ["no event", { event: "" }, "empty cell"],
    ["no part of term", { part: "&nbsp;" }, "empty cell"],
  ])("%s", (_name, row, reason) => {
    const { dates, rejected } = parse(page([row]));
    expect(dates).toHaveLength(40);
    expect(rejected).toEqual({ [reason]: 1 });
  });

  it("a row with a missing cell", () => {
    expect(parse(page().replace("</tbody>", "<tr><td>Winter Quarter</td><td>Monday, January 4, 2027</td></tr></tbody>")).rejected).toEqual({ "wrong number of cells": 1 });
  });

  it("dates for faculty, which don't count as rejected", () => {
    const { dates, rejected } = parse(page(Array.from({ length: 10 }, () => ({ event: "<a href='/x'>Grade Submission</a> Deadline for Faculty" }))));
    expect(dates).toHaveLength(40);
    expect(rejected).toEqual({});
  });
});

describe("pages that are refused", () => {
  it.each([
    ["no table", "<html><body>Down for maintenance</body></html>"],
    ["a missing column", page([], { headers: ["Term", "Date", "Part of Term", "Event", "Kind"] })],
    ["the same column twice", page([], { headers: ["Term", "Date", "Date", "Event", "Category"] })],
    ["two calendars", page() + page()],
    ["too few good rows", page([], { good: 19 })],
    ["too many rejected rows", page([{ date: "Soon" }, { date: "Soon" }, { date: "Soon" }])],
  ])("%s", (_name, html) => {
    expect(() => parse(html)).toThrow();
  });

  it("leaves out dates to be decided, however many, and doesn't count them as rejected", () => {
    const { dates, rejected } = parse(page(Array.from({ length: 30 }, (_, i) => ({ date: i % 2 ? "TBD" : "tba" }))));
    expect(dates).toHaveLength(parse(page()).dates.length);
    expect(rejected).toEqual({});
  });

  it("allows 20 rows, and up to one rejected row in twenty", () => {
    expect(parse(page([], { good: 20 })).dates).toHaveLength(20);
    expect(parse(page([{ date: "Soon" }, { date: "Soon" }], { good: 38 })).dates).toHaveLength(38);
  });

  it("says how many rows were rejected and why", () => {
    expect(() => parse(page([{ date: "Soon" }, { date: "Soon" }, { category: "x" }]))).toThrow("3 of 43 rows rejected (unreadable date: 2, unknown category: 1)");
  });
});

describe("tables inside tables", () => {
  const HEAD = `<tr>${HEADERS.map((h) => `<th>${h}</th>`).join("")}</tr>`;

  it("refuses a calendar with a table in it", () => {
    expect(() => parse(page([{ event: "Last Day <table><tr><td>to Drop</td></tr></table>" }]))).toThrow("another table");
  });

  it("reads a calendar that is inside another table", () => {
    expect(parse(`<table><tr><th>Menu</th><td>${page()}</td></tr></table>`).dates).toHaveLength(40);
  });

  // Usually well under 100 ms, and minutes if each table is read again for the ones around it. So the limit isn't tight
  it.each([
    ["with the calendar's columns", `<table>${HEAD}<tr><td>`],
    ["inside each other's headers", "<table><tr><th>Term"],
    ["without columns", "<table><tr><td>"],
  ])("takes little time for thousands of tables %s", (_name, open) => {
    const start = performance.now();
    expect(() => parse(open.repeat(DEPTH))).toThrow();
    expect(performance.now() - start).toBeLessThan(5_000);
  }, 60_000);

  it("takes little time for thousands of parts of one term", () => {
    const start = performance.now();
    const { dates } = parse(page(Array.from({ length: 10_000 }, (_, i) => ({ event: "X", part: `Part ${i}` }))));
    expect(dates.filter((d) => d.event === "X")).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(5_000);
  }, 60_000);
});

describe("columns and text", () => {
  it("finds the columns by their header", () => {
    const html = page().replace(/<th[^>]*> Term <\/th>(.*?)<\/tr>/, "$1<th> Term </th></tr>").replace(/<td> Winter Quarter <\/td>(.*?)<\/tr>/g, "$1<td> Winter Quarter </td></tr>");
    expect(parse(html).dates[0]).toEqual({
      term: "Winter Quarter", startDate: "2027-01-04", endDate: "2027-01-04", partOfTerm: "Full Term", event: "Event 0", category: "term",
    });
  });

  it("reads the text inside links and paragraphs, without comments", () => {
    const { dates } = parse(page([{ event: "<p>Last Day to\n <a href='https://example.com'>Drop&nbsp;&amp; Add</a></p><!-- old --><p>(By 5 p.m.)</p>" }]));
    expect(dates.at(-1)!.event).toBe("Last Day to Drop & Add (By 5 p.m.)");
  });

  it("merges rows that differ only in part of term", () => {
    const { dates } = parse(page([{ event: "X", part: "Part of Term B" }, { event: "X", part: "Full Term, Part of Term B" }, { event: "X", category: "Co-op Dates" }]));
    expect(dates.filter((d) => d.event === "X")).toEqual([
      expect.objectContaining({ partOfTerm: "Full Term, Part of Term B", category: "term" }),
      expect.objectContaining({ partOfTerm: "Full Term", category: "coop" }),
    ]);
  });

  it("keeps the first of two merged dates, with what else it holds", () => {
    const date = { term: "T", startDate: "2027-01-04", endDate: "2027-01-04", partOfTerm: "Part of Term A", event: "E", category: "term" } as const;
    expect(mergePartsOfTerm([{ ...date, from: 1 }, { ...date, partOfTerm: "Part of Term B", from: 2 }])).toEqual([{ ...date, partOfTerm: "Part of Term A, Part of Term B", from: 1 }]);
  });
});

describe("the link to next year's page", () => {
  const PATH = "/provost/policies-calendars/academic-calendars/2028-2029-academic-calendar";
  const nextOf = (href: string) => parse(page([], { after: `<a href="${href}">next</a>` })).nextYearUrl;

  it("is found, relative or whole", () => {
    expect(nextOf(PATH)).toBe(`https://drexel.edu${PATH}`);
    expect(nextOf(`https://drexel.edu${PATH}?a=b#c`)).toBe(`https://drexel.edu${PATH}`);
  });

  it.each([
    [PATH.replace("2028-2029", "2027-2028")],
    [PATH.replace("2028-2029", "2029-2030")],
    [PATH.replace("2028-2029", "2028-2030")],
    [`https://example.com${PATH}`],
    [`http://drexel.edu${PATH}`],
    ["/elsewhere/2028-2029-academic-calendar"],
    ["https://["],
  ])("isn't %s", (href) => {
    expect(nextOf(href)).toBeNull();
  });
});
