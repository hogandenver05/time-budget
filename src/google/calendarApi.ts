import type { WeekRange } from '../utils/week';

export interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  status?: string;
  start?: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
  end?: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
}

interface GoogleCalendarEventsResponse {
  items?: GoogleCalendarEvent[];
  nextPageToken?: string;
  error?: {
    message?: string;
  };
}

/**
 * Fetches expanded primary-calendar events that overlap the requested local week.
 */
export async function fetchGoogleCalendarWeekEvents(
  accessToken: string,
  weekRange: WeekRange
): Promise<GoogleCalendarEvent[]> {
  const events: GoogleCalendarEvent[] = [];
  let pageToken: string | undefined;

  do {
    const query = new URLSearchParams({
      timeMin: weekRange.start.toISOString(),
      timeMax: weekRange.endExclusive.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      showDeleted: 'false',
      maxResults: '2500',
      fields: 'nextPageToken,items(id,summary,status,start(date,dateTime,timeZone),end(date,dateTime,timeZone))',
    });

    if (pageToken) {
      query.set('pageToken', pageToken);
    }

    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?${query.toString()}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    const payload = (await response.json()) as GoogleCalendarEventsResponse;

    if (!response.ok) {
      throw new Error(
        payload.error?.message ||
          `Google Calendar request failed with status ${response.status}.`
      );
    }

    events.push(
      ...(payload.items || []).filter(
        (event) => event.id && event.status !== 'cancelled'
      )
    );

    pageToken = payload.nextPageToken;
  } while (pageToken);

  return events;
}
