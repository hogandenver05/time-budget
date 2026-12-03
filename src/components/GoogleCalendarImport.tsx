import { useEffect, useMemo, useState } from 'react';
import type { Category } from '../types/category';
import type { Priority } from '../types/activity';
import {
  createActivity,
  getActivities,
} from '../firebase/firestore';
import {
  fetchGoogleCalendarWeekEvents,
  type GoogleCalendarEvent,
} from '../google/calendarApi';
import {
  loadGoogleIdentityServices,
  requestGoogleCalendarAccessToken,
} from '../google/calendarOAuth';
import { mapCalendarEventsToActivities } from '../google/calendarImport';
import { getCurrentWeekRange, type WeekRange } from '../utils/week';

interface GoogleCalendarImportProps {
  userId: string;
  categories: (Category & { id: string })[];
  onImported: () => Promise<void> | void;
}

export function GoogleCalendarImport({
  userId,
  categories,
  onImported,
}: GoogleCalendarImportProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [googleLoadError, setGoogleLoadError] = useState<string | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [importing, setImporting] = useState(false);
  const [hasFetchedEvents, setHasFetchedEvents] = useState(false);
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [priority, setPriority] = useState<Priority>('need');
  const [weekRange, setWeekRange] = useState<WeekRange>(() => getCurrentWeekRange());
  const [error, setError] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);

  const availableCategories = useMemo(
    () => categories.filter((category) => !category.archived),
    [categories]
  );

  useEffect(() => {
    let isMounted = true;

    loadGoogleIdentityServices()
      .then(() => {
        if (isMounted) {
          setGoogleReady(true);
        }
      })
      .catch((loadError: unknown) => {
        if (isMounted) {
          setGoogleLoadError(
            loadError instanceof Error
              ? loadError.message
              : 'Unable to load Google authorization.'
          );
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (availableCategories.length === 0) {
      setCategoryId('');
      return;
    }

    const currentCategoryExists = availableCategories.some(
      (category) => category.id === categoryId
    );

    if (!currentCategoryExists) {
      const defaultCategory =
        availableCategories.find(
          (category) => category.name.toLowerCase() === 'work'
        ) || availableCategories[0];

      setCategoryId(defaultCategory.id);
    }
  }, [availableCategories, categoryId]);

  const handleOpen = () => {
    setError(null);
    setResultMessage(null);
    setIsOpen(true);
  };

  const handleFetchEvents = async () => {
    setError(null);
    setResultMessage(null);
    setLoadingEvents(true);

    try {
      // Request the token before the first await so Google's popup remains
      // directly associated with this button click.
      const accessTokenPromise = requestGoogleCalendarAccessToken();
      const accessToken = await accessTokenPromise;
      const currentWeek = getCurrentWeekRange();
      const calendarEvents = await fetchGoogleCalendarWeekEvents(
        accessToken,
        currentWeek
      );

      setWeekRange(currentWeek);
      setEvents(calendarEvents);
      setSelectedEventIds(calendarEvents.map((event) => event.id));
      setHasFetchedEvents(true);
    } catch (fetchError: unknown) {
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : 'Unable to import events from Google Calendar.'
      );
    } finally {
      setLoadingEvents(false);
    }
  };

  const handleToggleEvent = (eventId: string, checked: boolean) => {
    setSelectedEventIds((current) =>
      checked
        ? [...current, eventId]
        : current.filter((selectedId) => selectedId !== eventId)
    );
  };

  const handleToggleAll = (checked: boolean) => {
    setSelectedEventIds(checked ? events.map((event) => event.id) : []);
  };

  const handleImport = async () => {
    if (!categoryId) {
      setError('Choose a category for the imported events.');
      return;
    }

    const selectedEvents = events.filter((event) =>
      selectedEventIds.includes(event.id)
    );

    if (selectedEvents.length === 0) {
      setError('Select at least one event to import.');
      return;
    }

    setError(null);
    setResultMessage(null);
    setImporting(true);

    try {
      const drafts = mapCalendarEventsToActivities(selectedEvents, {
        categoryId,
        priority,
        weekRange,
      });

      if (drafts.length === 0) {
        throw new Error(
          'The selected events did not contain any importable time blocks.'
        );
      }

      const existingActivities = await getActivities(userId);
      const existingImportKeys = new Set(
        existingActivities
          .filter(
            (activity) =>
              activity.source === 'google-calendar' &&
              activity.sourceEventId &&
              activity.scheduledDateLocal
          )
          .map(
            (activity) =>
              `${activity.sourceEventId}::${activity.scheduledDateLocal}`
          )
      );

      const newDrafts = drafts.filter(
        (draft) =>
          !existingImportKeys.has(
            `${draft.sourceEventId}::${draft.scheduledDateLocal}`
          )
      );
      const duplicateCount = drafts.length - newDrafts.length;

      const writeResults = await Promise.allSettled(
        newDrafts.map((draft) => createActivity(userId, draft))
      );
      const importedCount = writeResults.filter(
        (result) => result.status === 'fulfilled'
      ).length;
      const failedCount = writeResults.length - importedCount;

      if (failedCount > 0) {
        throw new Error(
          `Imported ${importedCount} time block(s), but ${failedCount} could not be saved. Retry the import to attempt the remaining blocks.`
        );
      }

      setResultMessage(
        `Imported ${importedCount} time block(s). Skipped ${duplicateCount} block(s) that were already imported.`
      );

      await onImported();
    } catch (importError: unknown) {
      setError(
        importError instanceof Error
          ? importError.message
          : 'Unable to save the selected calendar events.'
      );
    } finally {
      setImporting(false);
    }
  };

  const weekLabel = formatWeekRange(weekRange);

  return (
    <>
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          onClick={handleOpen}
          className="px-4 py-2.5 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        >
          Import from Google Calendar
        </button>
        {!googleReady && !googleLoadError && (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Loading Google authorization...
          </span>
        )}
        {googleLoadError && (
          <span className="text-xs text-red-600 dark:text-red-400">
            {googleLoadError}
          </span>
        )}
      </div>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/70"
          onClick={(event) => {
            if (event.target === event.currentTarget && !importing) {
              setIsOpen(false);
            }
          }}
        >
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-gray-700">
              <div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                  Import this week's events
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {weekLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                disabled={importing}
                aria-label="Close calendar import"
                className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Calendar events are imported as one-time activities for their
                actual dates. They will not repeat in future weeks.
              </p>

              {googleLoadError && (
                <p className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300">
                  {googleLoadError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Activity category
                  </span>
                  <select
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                    disabled={availableCategories.length === 0 || importing}
                    className="w-full px-3 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    {availableCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Default priority
                  </span>
                  <select
                    value={priority}
                    onChange={(event) =>
                      setPriority(event.target.value as Priority)
                    }
                    disabled={importing}
                    className="w-full px-3 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  >
                    <option value="need">Need</option>
                    <option value="want">Want</option>
                  </select>
                </label>
              </div>

              {availableCategories.length === 0 && (
                <p className="text-sm text-red-600 dark:text-red-400">
                  Create a category before importing calendar events.
                </p>
              )}

              {!hasFetchedEvents ? (
                <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-6 text-center">
                  <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
                    Connect a Google account and load events from your primary
                    calendar.
                  </p>
                  <button
                    type="button"
                    onClick={handleFetchEvents}
                    disabled={!googleReady || loadingEvents || !!googleLoadError}
                    className="px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loadingEvents ? 'Loading events...' : 'Load this week from Google'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={
                          events.length > 0 &&
                          selectedEventIds.length === events.length
                        }
                        onChange={(event) =>
                          handleToggleAll(event.currentTarget.checked)
                        }
                        disabled={events.length === 0 || importing}
                        className="rounded border-gray-300"
                      />
                      Select all events
                    </label>
                    <button
                      type="button"
                      onClick={handleFetchEvents}
                      disabled={loadingEvents || importing}
                      className="text-sm text-primary-600 dark:text-primary-400 hover:underline disabled:opacity-50"
                    >
                      {loadingEvents ? 'Refreshing...' : 'Refresh'}
                    </button>
                  </div>

                  {events.length === 0 ? (
                    <p className="rounded-lg bg-gray-50 dark:bg-gray-700/50 p-5 text-sm text-center text-gray-600 dark:text-gray-300">
                      No events were found on your primary calendar for this week.
                    </p>
                  ) : (
                    <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                      {events.map((event) => (
                        <label
                          key={event.id}
                          className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selectedEventIds.includes(event.id)}
                            onChange={(changeEvent) =>
                              handleToggleEvent(
                                event.id,
                                changeEvent.currentTarget.checked
                              )
                            }
                            disabled={importing}
                            className="mt-1 rounded border-gray-300"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-gray-900 dark:text-white break-words">
                              {event.summary?.trim() || 'Untitled event'}
                            </span>
                            <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                              {formatEventWhen(event)}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {error && (
                <p role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300">
                  {error}
                </p>
              )}

              {resultMessage && (
                <p role="status" className="p-3 rounded-lg bg-green-50 dark:bg-green-900/20 text-sm text-green-700 dark:text-green-300">
                  {resultMessage}
                </p>
              )}
            </div>

            {hasFetchedEvents && events.length > 0 && (
              <div className="flex items-center justify-between gap-3 p-5 border-t border-gray-200 dark:border-gray-700">
                <span className="text-sm text-gray-500 dark:text-gray-400">
                  {selectedEventIds.length} of {events.length} selected
                </span>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={
                    importing ||
                    selectedEventIds.length === 0 ||
                    !categoryId
                  }
                  className="px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {importing ? 'Importing...' : 'Import selected events'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function formatWeekRange(weekRange: WeekRange): string {
  const firstDate = new Date(`${weekRange.startDateLocal}T12:00:00`);
  const finalDate = new Date(weekRange.endExclusive);
  finalDate.setDate(finalDate.getDate() - 1);

  const dateOptions: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
  };

  return `${firstDate.toLocaleDateString(undefined, dateOptions)} to ${finalDate.toLocaleDateString(undefined, {
    ...dateOptions,
    year: 'numeric',
  })}`;
}

function formatEventWhen(event: GoogleCalendarEvent): string {
  if (event.start?.date) {
    const start = new Date(`${event.start.date}T12:00:00`);
    return `${start.toLocaleDateString()} · All day`;
  }

  if (!event.start?.dateTime || !event.end?.dateTime) {
    return 'Time not available';
  }

  const start = new Date(event.start.dateTime);
  const end = new Date(event.end.dateTime);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Time not available';
  }

  const dateLabel = start.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const timeOptions: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
  };

  return `${dateLabel} · ${start.toLocaleTimeString(undefined, timeOptions)} to ${end.toLocaleTimeString(undefined, timeOptions)}`;
}
