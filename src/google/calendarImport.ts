import type { Activity, Priority } from '../types/activity';
import type { GoogleCalendarEvent } from './calendarApi';
import type { WeekRange } from '../utils/week';
import {
  getDayOfWeekForDate,
  toLocalDateKey,
} from '../utils/week';

export type CalendarActivityDraft = Omit<Activity, 'createdAt' | 'updatedAt'>;

export interface CalendarImportOptions {
  categoryId: string;
  priority: Priority;
  weekRange: WeekRange;
}

/**
 * Converts Google Calendar events to date-stamped activity records.
 * Timed events are split at local midnight; all-day events create one 24-hour
 * activity for each date they cover within the requested week.
 */
export function mapCalendarEventsToActivities(
  events: GoogleCalendarEvent[],
  options: CalendarImportOptions
): CalendarActivityDraft[] {
  const activities: CalendarActivityDraft[] = [];

  for (const event of events) {
    if (!event.id || !event.start || !event.end) {
      continue;
    }

    const label = event.summary?.trim() || 'Untitled event';

    if (event.start.date && event.end.date) {
      activities.push(
        ...mapAllDayEvent(event, label, options)
      );
      continue;
    }

    if (event.start.dateTime && event.end.dateTime) {
      activities.push(
        ...mapTimedEvent(event, label, options)
      );
    }
  }

  return activities;
}

function mapAllDayEvent(
  event: GoogleCalendarEvent,
  label: string,
  options: CalendarImportOptions
): CalendarActivityDraft[] {
  const startDateLocal = maxDateKey(
    event.start!.date!,
    options.weekRange.startDateLocal
  );
  const endDateLocalExclusive = minDateKey(
    event.end!.date!,
    options.weekRange.endDateLocalExclusive
  );

  if (startDateLocal >= endDateLocalExclusive) {
    return [];
  }

  const activities: CalendarActivityDraft[] = [];
  let cursor = new Date(`${startDateLocal}T12:00:00`);

  while (toLocalDateKey(cursor) < endDateLocalExclusive) {
    const dateLocal = toLocalDateKey(cursor);

    activities.push(
      createActivityDraft(event.id, label, dateLocal, 1440, null, null, options)
    );

    cursor = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() + 1,
      12,
      0,
      0,
      0
    );
  }

  return activities;
}

function mapTimedEvent(
  event: GoogleCalendarEvent,
  label: string,
  options: CalendarImportOptions
): CalendarActivityDraft[] {
  const eventStart = new Date(event.start!.dateTime!);
  const eventEnd = new Date(event.end!.dateTime!);

  if (
    Number.isNaN(eventStart.getTime()) ||
    Number.isNaN(eventEnd.getTime()) ||
    eventEnd <= eventStart
  ) {
    return [];
  }

  const clippedStart = new Date(
    Math.max(eventStart.getTime(), options.weekRange.start.getTime())
  );
  const clippedEnd = new Date(
    Math.min(eventEnd.getTime(), options.weekRange.endExclusive.getTime())
  );

  if (clippedEnd <= clippedStart) {
    return [];
  }

  const activities: CalendarActivityDraft[] = [];
  let cursor = clippedStart;

  while (cursor < clippedEnd) {
    const nextLocalMidnight = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() + 1,
      0,
      0,
      0,
      0
    );
    const segmentEnd = new Date(
      Math.min(clippedEnd.getTime(), nextLocalMidnight.getTime())
    );
    const minutesPerDay = Math.round(
      (segmentEnd.getTime() - cursor.getTime()) / 60000
    );

    if (minutesPerDay > 0) {
      activities.push(
        createActivityDraft(
          event.id,
          label,
          toLocalDateKey(cursor),
          minutesPerDay,
          formatLocalTime(cursor),
          formatLocalTime(segmentEnd),
          options
        )
      );
    }

    cursor = segmentEnd;
  }

  return activities;
}

function createActivityDraft(
  sourceEventId: string,
  label: string,
  scheduledDateLocal: string,
  minutesPerDay: number,
  startTimeLocal: string | null,
  endTimeLocal: string | null,
  options: CalendarImportOptions
): CalendarActivityDraft {
  return {
    categoryId: options.categoryId,
    label,
    priority: options.priority,
    daysOfWeek: [getDayOfWeekForDate(scheduledDateLocal)],
    minutesPerDay,
    startTimeLocal,
    endTimeLocal,
    scheduledDateLocal,
    source: 'google-calendar',
    sourceEventId,
  };
}

function formatLocalTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${hours}:${minutes}`;
}

function maxDateKey(first: string, second: string): string {
  return first > second ? first : second;
}

function minDateKey(first: string, second: string): string {
  return first < second ? first : second;
}
