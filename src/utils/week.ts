export interface WeekRange {
  start: Date;
  endExclusive: Date;
  startDateLocal: string;
  endDateLocalExclusive: string;
}

/**
 * Formats a JavaScript Date as a local YYYY-MM-DD date key.
 */
export function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

/**
 * Returns the Sunday-to-Sunday range containing the provided local date.
 */
export function getCurrentWeekRange(referenceDate: Date = new Date()): WeekRange {
  const start = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - referenceDate.getDay(),
    0,
    0,
    0,
    0
  );
  const endExclusive = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 7,
    0,
    0,
    0,
    0
  );

  return {
    start,
    endExclusive,
    startDateLocal: toLocalDateKey(start),
    endDateLocalExclusive: toLocalDateKey(endExclusive),
  };
}

/**
 * Returns the local YYYY-MM-DD date for a weekday in a Sunday-starting week.
 */
export function getDateForWeekday(
  weekStartDateLocal: string,
  dayOfWeek: number
): string {
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    throw new RangeError('dayOfWeek must be an integer from 0 through 6');
  }

  const [year, month, day] = weekStartDateLocal.split('-').map(Number);
  const date = new Date(year, month - 1, day + dayOfWeek);

  return toLocalDateKey(date);
}

/**
 * Returns the weekday index for a local YYYY-MM-DD date key.
 */
export function getDayOfWeekForDate(dateLocal: string): number {
  const [year, month, day] = dateLocal.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Determines whether an activity applies to a specific local calendar date.
 * Date-stamped activities are one-off entries; entries without a date recur weekly.
 */
export function activityOccursOnDate(
  activity: {
    daysOfWeek: number[];
    scheduledDateLocal?: string | null;
  },
  dateLocal: string
): boolean {
  if (activity.scheduledDateLocal) {
    return activity.scheduledDateLocal === dateLocal;
  }

  return activity.daysOfWeek.includes(getDayOfWeekForDate(dateLocal));
}
