// Day boundaries in the household's time zone (the server may run in UTC).

function localParts(
  date: Date,
  timeZone: string
): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parseInt(parts.find((p) => p.type === type)?.value || "0", 10);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

function offsetMs(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** The instant of local midnight for a calendar date in `timeZone`. */
export function zonedMidnight(year: number, month1: number, day: number, timeZone: string): Date {
  const utcGuess = Date.UTC(year, month1 - 1, day);
  let result = utcGuess - offsetMs(new Date(utcGuess), timeZone);
  // Second pass for the days when the offset changes (DST)
  result = utcGuess - offsetMs(new Date(result), timeZone);
  return new Date(result);
}

function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return "Europe/Kyiv";
  }
}

/** Start of the local day that contains `date`. */
export function startOfLocalDay(date: Date, timeZone: string): Date {
  const zone = safeZone(timeZone);
  const p = localParts(date, zone);
  return zonedMidnight(p.y, p.m, p.d, zone);
}

/** Start of the local week (Monday) that contains `date`. */
export function startOfLocalWeek(date: Date, timeZone: string): Date {
  const zone = safeZone(timeZone);
  const p = localParts(date, zone);
  const weekday = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); // 0 = Sunday
  const diffToMonday = (weekday + 6) % 7;
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d - diffToMonday));
  return zonedMidnight(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), zone);
}
