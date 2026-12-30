const isLeapYear = (year: number): boolean => new Date(year, 1, 29).getDate() === 29;

/** The day a birthday is celebrated in a year: the date itself, but 28 February for 29 February outside leap years. */
export function birthdayInYear(month: number, day: number, year: number): { month: number; day: number } {
  return month === 2 && day === 29 && !isLeapYear(year) ? { month: 2, day: 28 } : { month, day };
}

/** The year in which a birthday is next celebrated, counting today: this year, or next year once it has passed. Uses local time. */
export function nextBirthdayYear(month: number, day: number, now: Date): number {
  const thisYear = birthdayInYear(month, day, now.getFullYear());
  const todayMonth = now.getMonth() + 1;
  const passed = thisYear.month < todayMonth || (thisYear.month === todayMonth && thisYear.day < now.getDate());
  return passed ? now.getFullYear() + 1 : now.getFullYear();
}
