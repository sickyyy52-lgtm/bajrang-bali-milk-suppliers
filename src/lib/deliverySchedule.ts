/**
 * Pure delivery-schedule helpers shared by checkout, the admin calendar
 * and automated tests. All dates are handled as local calendar dates
 * in Asia/Kolkata semantics (ISO strings, YYYY-MM-DD).
 */

/** ISO day of week: 1 = Monday … 7 = Sunday (matches Postgres extract(isodow)). */
export function isoDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  // Use local date construction (not UTC parsing) to avoid timezone drift
  const date = new Date(y, (m || 1) - 1, d || 1);
  const jsDay = date.getDay(); // 0 = Sunday … 6 = Saturday
  return jsDay === 0 ? 7 : jsDay;
}

export function toIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIsoDate(): string {
  return toIsoDate(new Date());
}

export function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, (d || 1) + days);
  return toIsoDate(date);
}

/**
 * First calendar date (today or later) whose ISO weekday is in `operatingDays`.
 * An empty/unset operating-day list means the store operates every day.
 */
export function nextOperatingDate(fromIso: string, operatingDays: number[] | null | undefined): string {
  for (let i = 0; i < 14; i += 1) {
    const candidate = addDaysIso(fromIso, i);
    if (!operatingDays || operatingDays.length === 0) return candidate;
    if (operatingDays.includes(isoDayOfWeek(candidate))) return candidate;
  }
  return fromIso;
}

export function isOperatingDate(dateStr: string, operatingDays: number[] | null | undefined): boolean {
  if (!operatingDays || operatingDays.length === 0) return true;
  return operatingDays.includes(isoDayOfWeek(dateStr));
}

/** Monday-start week containing `dateStr`. */
export function startOfWeekIso(dateStr: string): string {
  const isodow = isoDayOfWeek(dateStr);
  return addDaysIso(dateStr, -(isodow - 1));
}

/** Month grid (Monday-start, 6 rows × 7 cols) for a YYYY-MM month. */
export function monthGrid(monthIso: string): string[][] {
  const [y, m] = monthIso.split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const start = startOfWeekIso(first);
  const weeks: string[][] = [];
  let cursor = start;
  for (let w = 0; w < 6; w += 1) {
    const week: string[] = [];
    for (let d = 0; d < 7; d += 1) {
      week.push(cursor);
      cursor = addDaysIso(cursor, 1);
    }
    weeks.push(week);
  }
  return weeks;
}
