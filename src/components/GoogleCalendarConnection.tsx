import { useEffect, useMemo, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { doc, onSnapshot } from 'firebase/firestore';
import type { Timestamp } from 'firebase/firestore';
import type { Category } from '../types/category';
import type { Priority } from '../types/activity';
import { db, functions } from '../firebase/config';

interface GoogleCalendarConnectionProps {
  userId: string;
  categories: (Category & { id: string })[];
  onSynced: () => Promise<void> | void;
}

interface GoogleCalendarConnectionRecord {
  status?: 'connected' | 'syncing' | 'error' | 'reauthorization_required';
  categoryId?: string;
  priority?: Priority;
  timeZone?: string;
  lastSyncedAt?: Timestamp;
  lastSyncError?: string;
}

interface StartConnectionResponse {
  authorizationUrl: string;
}

export function GoogleCalendarConnection({
  userId,
  categories,
  onSynced,
}: GoogleCalendarConnectionProps) {
  const activeCategories = useMemo(
    () => categories.filter((category) => !category.archived),
    [categories]
  );
  const [categoryId, setCategoryId] = useState('');
  const [priority, setPriority] = useState<Priority>('need');
  const [connection, setConnection] = useState<GoogleCalendarConnectionRecord | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastSyncTimeRef = useRef<number | null>(null);
  const onSyncedRef = useRef(onSynced);

  useEffect(() => {
    onSyncedRef.current = onSynced;
  }, [onSynced]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const callbackStatus = query.get('googleCalendar');

    if (callbackStatus === 'cancelled') {
      setError('Google Calendar permission was not granted.');
    } else if (callbackStatus === 'error') {
      setError('Google Calendar connection failed. Check the Functions logs, then try again.');
    }

    if (callbackStatus) {
      query.delete('googleCalendar');
      const remainingQuery = query.toString();
      const nextUrl = `${window.location.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, document.title, nextUrl);
    }
  }, []);

  useEffect(() => {
    if (activeCategories.length === 0) {
      setCategoryId('');
      return;
    }

    const categoryStillExists = activeCategories.some((category) => category.id === categoryId);
    if (!categoryStillExists) {
      const workCategory = activeCategories.find(
        (category) => category.name.toLowerCase() === 'work'
      );
      setCategoryId(workCategory?.id || activeCategories[0].id);
    }
  }, [activeCategories, categoryId]);

  useEffect(() => {
    const connectionRef = doc(db, 'googleCalendarConnections', userId);
    return onSnapshot(
      connectionRef,
      (snapshot) => {
        const nextConnection = snapshot.exists()
          ? (snapshot.data() as GoogleCalendarConnectionRecord)
          : null;
        setConnection(nextConnection);
        setError(null);

        const nextSyncTime = nextConnection?.lastSyncedAt?.toMillis?.() ?? null;
        if (nextSyncTime && nextSyncTime !== lastSyncTimeRef.current) {
          lastSyncTimeRef.current = nextSyncTime;
          void onSyncedRef.current();
        }
      },
      (snapshotError) => {
        setError(snapshotError.message || 'Unable to read Google Calendar connection status.');
      }
    );
  }, [userId]);

  const handleConnect = async () => {
    if (!categoryId) {
      setError('Create or select a category before connecting Google Calendar.');
      return;
    }

    setConnecting(true);
    setError(null);

    try {
      const startConnection = httpsCallable<
        {
          categoryId: string;
          priority: Priority;
          timeZone: string;
          returnOrigin: string;
        },
        StartConnectionResponse
      >(functions, 'startGoogleCalendarConnection');

      const result = await startConnection({
        categoryId,
        priority,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        returnOrigin: window.location.origin,
      });

      window.location.assign(result.data.authorizationUrl);
    } catch (connectError) {
      setError(
        connectError instanceof Error
          ? connectError.message
          : 'Unable to start Google Calendar connection.'
      );
      setConnecting(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setError(null);

    try {
      const syncNow = httpsCallable(functions, 'syncGoogleCalendarNow');
      await syncNow();
    } catch (syncError) {
      setError(
        syncError instanceof Error
          ? syncError.message
          : 'Unable to synchronize Google Calendar.'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    const confirmed = window.confirm(
      'Disconnect Google Calendar and remove its synchronized activities from Time Budget?'
    );
    if (!confirmed) return;

    setDisconnecting(true);
    setError(null);

    try {
      const disconnect = httpsCallable(functions, 'disconnectGoogleCalendar');
      await disconnect();
      await onSynced();
    } catch (disconnectError) {
      setError(
        disconnectError instanceof Error
          ? disconnectError.message
          : 'Unable to disconnect Google Calendar.'
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const connected = connection?.status === 'connected' || connection?.status === 'syncing';
  const selectedCategory = activeCategories.find(
    (category) => category.id === connection?.categoryId
  );
  const lastSyncedLabel = connection?.lastSyncedAt
    ? connection.lastSyncedAt.toDate().toLocaleString()
    : 'Not synchronized yet';

  return (
    <section className="w-full sm:w-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900 dark:text-white">Google Calendar</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {connected
              ? 'Primary calendar is connected. Changes sync automatically about every 15 minutes.'
              : 'Connect your primary calendar to keep this week up to date.'}
          </p>
        </div>
        {connected && (
          <span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
            Connected
          </span>
        )}
      </div>

      {!connected && (
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3">
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">
              Default category for calendar events
            </span>
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              disabled={activeCategories.length === 0 || connecting}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-white"
            >
              {activeCategories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">
              Default priority
            </span>
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value as Priority)}
              disabled={connecting}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-white"
            >
              <option value="need">Need</option>
              <option value="want">Want</option>
            </select>
          </label>
        </div>
      )}

      {connected && (
        <div className="text-sm text-gray-600 dark:text-gray-300 space-y-1">
          <p>Category: <span className="font-medium">{selectedCategory?.name || 'Saved category'}</span></p>
          <p>Priority: <span className="font-medium capitalize">{connection?.priority || 'Need'}</span></p>
          <p>Last synchronized: <span className="font-medium">{lastSyncedLabel}</span></p>
        </div>
      )}

      {connection?.status === 'reauthorization_required' && (
        <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
          Google authorization expired. Reconnect Google Calendar.
        </p>
      )}

      {(error || connection?.lastSyncError) && (
        <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error || connection?.lastSyncError}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {!connected ? (
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting || activeCategories.length === 0}
            className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium disabled:opacity-50"
          >
            {connecting ? 'Opening Google...' : 'Connect Google Calendar'}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={handleSyncNow}
              disabled={syncing || disconnecting}
              className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium disabled:opacity-50"
            >
              {syncing ? 'Syncing...' : 'Sync now'}
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={disconnecting || syncing}
              className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium disabled:opacity-50"
            >
              {disconnecting ? 'Disconnecting...' : 'Disconnect'}
            </button>
          </>
        )}
      </div>

      <p className="text-xs text-gray-500 dark:text-gray-400">
        Calendar events are read-only in Time Budget. To edit an event, change it in Google Calendar.
      </p>
    </section>
  );
}
