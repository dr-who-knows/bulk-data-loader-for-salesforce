/** Calendar days in local time, written "2026-12-11" so they sort as text. */

export interface DayRange {
  from: string;
  to: string;
}

/** How far back Salesforce keeps Bulk API jobs. */
const KEPT_DAYS = 7;

export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dayDate(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year!, month! - 1, day!);
}

/** The days that can be picked: today and the six before it. */
export function keptDays(now = new Date()): DayRange {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEPT_DAYS + 1);
  return { from: dayKey(from), to: dayKey(now) };
}

/** Whole weeks, Sunday first, holding this month and every day that can be picked. */
export function calendarDays(now = new Date()): string[] {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const oldest = dayDate(keptDays(now).from);
  const day = new Date(Math.min(monthStart.getTime(), oldest.getTime()));
  day.setDate(day.getDate() - day.getDay());
  const days: string[] = [];
  while (day <= monthEnd || day.getDay() !== 0) {
    days.push(dayKey(day));
    day.setDate(day.getDate() + 1);
  }
  return days;
}

export function rangeLabel({ from, to }: DayRange): string {
  const format = new Intl.DateTimeFormat([], { day: "numeric", month: "short" });
  return from === to ? format.format(dayDate(from)) : format.formatRange(dayDate(from), dayDate(to));
}
