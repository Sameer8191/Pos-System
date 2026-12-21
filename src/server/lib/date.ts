import "server-only";
type CalendarDate = {
  year: number;
  month: number;
  day: number;
};

const getCalendarDate = (date: Date, timeZone: string): CalendarDate => {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError("Date must be valid");
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
};

const getFinancialYearStartYear = (date: Date, timeZone: string): number => {
  const { year, month } = getCalendarDate(date, timeZone);
  return month >= 4 ? year : year - 1;
};

// Convert a wall-clock date in a timezone to its corresponding UTC instant.
const zonedDateTimeToUtc = (
  year: number,
  month: number,
  day: number,
  timeZone: string,
): Date => {
  const targetUtc = Date.UTC(year, month - 1, day);
  let candidateUtc = targetUtc;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    }).formatToParts(new Date(candidateUtc));
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const representedUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    candidateUtc = targetUtc - (representedUtc - candidateUtc);
  }

  return new Date(candidateUtc);
};

/** POS financial years use the store timezone, defaulting to India Standard Time. */
export const getFinancialYear = (
  date: Date,
  timeZone = "Asia/Kolkata",
): string => {
  const startYear = getFinancialYearStartYear(date, timeZone);
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
};

export const getFinancialYearStart = (
  date: Date,
  timeZone = "Asia/Kolkata",
): Date => {
  const startYear = getFinancialYearStartYear(date, timeZone);
  return zonedDateTimeToUtc(startYear, 4, 1, timeZone);
};

export const getFinancialYearEnd = (
  date: Date,
  timeZone = "Asia/Kolkata",
): Date => {
  const startYear = getFinancialYearStartYear(date, timeZone);
  return new Date(zonedDateTimeToUtc(startYear + 1, 4, 1, timeZone).getTime() - 1);
};
