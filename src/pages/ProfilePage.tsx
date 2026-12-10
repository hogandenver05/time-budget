import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getFunctions, httpsCallable } from 'firebase/functions';
import {
  collection,
  doc,
  getFirestore,
  onSnapshot,
} from 'firebase/firestore';

import { useAuth } from '../hooks/useAuth';
import { logOut, deleteAccount } from '../firebase/auth';
import { getCategories } from '../firebase/firestore';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { getDefaultView, updateDefaultView } from '../firebase/firestore';
import type { DefaultView } from '../firebase/firestore';
import type { Category } from '../types/category';

type CalendarConnectionStatus =
  | 'disconnected'
  | 'syncing'
  | 'connected'
  | 'error'
  | 'reauthorization_required';

interface CalendarConnection {
  status: CalendarConnectionStatus;
  lastSyncedAt?: { toDate: () => Date };
  lastSyncError?: string;
}

interface StartConnectionRequest {
  categoryId: string;
  priority: 'need' | 'want';
  timeZone: string;
  returnOrigin: string;
}

interface StartConnectionResponse {
  authorizationUrl: string;
}

function ProfilePage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [defaultView, setDefaultView] = useState<DefaultView>('pie');

  useEffect(() => {
    if (!user) return;

    getDefaultView(user.uid)
      .then(setDefaultView)
      .catch((err) => setError(err.message || 'Failed to load view preference'));
  }, [user]);

  const handleDefaultViewChange = async (view: DefaultView) => {
    if (!user) return;

    try {
      setLoading(true);
      setError(null);
      await updateDefaultView(user.uid, view);
      setDefaultView(view);
    } catch (err: any) {
      setError(err.message || 'Failed to update view preference');
    } finally {
      setLoading(false);
    }
  };

  const [categories, setCategories] = useState<
    (Category & { id: string })[]
  >([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [priority, setPriority] = useState<'need' | 'want'>('need');

  const [connection, setConnection] =
    useState<CalendarConnection | null>(null);
  const [connectionLoading, setConnectionLoading] = useState(true);
  const [calendarActionLoading, setCalendarActionLoading] = useState(false);

  useEffect(() => {
    if (!user) return;

    let isMounted = true;

    const loadCategories = async () => {
      try {
        const result = await getCategories(user.uid);

        if (isMounted) {
          setCategories(result);

          if (result.length > 0) {
            setSelectedCategoryId(result[0].id);
          }
        }
      } catch (err) {
        if (isMounted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load categories.'
          );
        }
      }
    };

    loadCategories();

    return () => {
      isMounted = false;
    };
  }, [user]);

  useEffect(() => {
    if (!user) {
      setConnection(null);
      setConnectionLoading(false);
      return;
    }

    const connectionRef = doc(
      getFirestore(),
      'googleCalendarConnections',
      user.uid
    );

    const unsubscribe = onSnapshot(
      connectionRef,
      (snapshot) => {
        setConnection(
          snapshot.exists()
            ? (snapshot.data() as CalendarConnection)
            : null
        );
        setConnectionLoading(false);
      },
      (err) => {
        setError(err.message || 'Failed to load Google Calendar status.');
        setConnectionLoading(false);
      }
    );

    return unsubscribe;
  }, [user]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('googleCalendar');

    if (result === 'connected') {
      setError(null);
    } else if (result === 'error') {
      setError('Google Calendar connection failed. Please try again.');
    } else if (result === 'cancelled') {
      setError('Google Calendar authorization was cancelled.');
    }

    if (result) {
      params.delete('googleCalendar');

      const query = params.toString();
      const newUrl = query
        ? `${window.location.pathname}?${query}`
        : window.location.pathname;

      window.history.replaceState({}, '', newUrl);
    }
  }, []);

  const handleConnectCalendar = async () => {
    if (!user || !selectedCategoryId) {
      setError('Choose a category before connecting Google Calendar.');
      return;
    }

    try {
      setCalendarActionLoading(true);
      setError(null);

      const functions = getFunctions(undefined, 'us-central1');
      const startConnection = httpsCallable<
        StartConnectionRequest,
        StartConnectionResponse
      >(functions, 'startGoogleCalendarConnection');

      const result = await startConnection({
        categoryId: selectedCategoryId,
        priority,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        returnOrigin: window.location.origin,
      });

      window.location.assign(result.data.authorizationUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start Google Calendar connection.'
      );
      setCalendarActionLoading(false);
    }
  };

  const handleDisconnectCalendar = async () => {
    const confirmed = window.confirm(
      'Disconnect Google Calendar? Calendar events imported through this connection will also be removed from Time Budget.'
    );

    if (!confirmed) return;

    try {
      setCalendarActionLoading(true);
      setError(null);

      const functions = getFunctions(undefined, 'us-central1');
      const disconnect = httpsCallable(functions, 'disconnectGoogleCalendar');

      await disconnect();
      setConnection(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to disconnect Google Calendar.'
      );
    } finally {
      setCalendarActionLoading(false);
    }
  };

  const handleSyncNow = async () => {
    try {
      setCalendarActionLoading(true);
      setError(null);

      const functions = getFunctions(undefined, 'us-central1');
      const sync = httpsCallable(functions, 'syncGoogleCalendarNow');

      await sync();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to synchronize Google Calendar.'
      );
    } finally {
      setCalendarActionLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      setLoading(true);
      setError(null);
      await logOut();
      navigate('/landing');
    } catch (err: any) {
      setError(err.message || 'Failed to log out');
      setLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;

    try {
      setLoading(true);
      setError(null);
      await deleteAccount(user.uid);
      navigate('/landing');
    } catch (err: any) {
      setError(err.message || 'Failed to delete account');
      setLoading(false);
    }
  };

  if (!user) {
    return null;
  }

  const isConnected = connection?.status === 'connected';
  const needsReauthorization =
    connection?.status === 'reauthorization_required';

  const categoryName = (category: Category & { id: string }) => {
    const data = category as Category & {
      name?: string;
      label?: string;
    };

    return data.name || data.label || category.id;
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <button
          onClick={() => navigate('/')}
          className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2 transition-colors"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 19l-7-7 7-7"
            />
          </svg>
          Back to Weekly View
        </button>

        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
          Profile
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Manage your account settings
        </p>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
        </div>
      )}

      {/* Account Information */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">
          Account Information
        </h2>

        <div className="space-y-3">
          <div>
            <label className="text-sm font-medium text-gray-500 dark:text-gray-400">
              Email
            </label>
            <p className="text-gray-900 dark:text-white mt-1">{user.email}</p>
          </div>

          {user.displayName && (
            <div>
              <label className="text-sm font-medium text-gray-500 dark:text-gray-400">
                Display Name
              </label>
              <p className="text-gray-900 dark:text-white mt-1">
                {user.displayName}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Google Calendar Connection */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            Google Calendar
          </h2>

          <span
            className={`text-xs font-medium px-3 py-1 rounded-full ${isConnected
                ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                : needsReauthorization
                  ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
                  : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
              }`}
          >
            {connectionLoading
              ? 'Checking...'
              : isConnected
                ? 'Connected'
                : needsReauthorization
                  ? 'Reconnect required'
                  : connection?.status === 'syncing'
                    ? 'Syncing'
                    : 'Not connected'}
          </span>
        </div>

        <p className="text-sm text-gray-600 dark:text-gray-400 mb-5">
          Connect your primary Google Calendar to automatically reflect
          scheduled events in your Time Budget.
        </p>

        {connectionLoading ? (
          <LoadingSpinner size="sm" />
        ) : isConnected ? (
          <div className="space-y-4">
            <div className="rounded-lg bg-gray-50 dark:bg-gray-700/50 p-4">
              <p className="text-sm text-gray-700 dark:text-gray-300">
                Your primary Google Calendar is connected.
              </p>

              {connection?.lastSyncedAt && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                  Last synchronized:{' '}
                  {connection.lastSyncedAt.toDate().toLocaleString()}
                </p>
              )}

              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                Calendar changes are checked automatically every 15 minutes.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                onClick={handleSyncNow}
                disabled={calendarActionLoading}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
              >
                {calendarActionLoading ? 'Please wait...' : 'Sync Now'}
              </button>

              <button
                onClick={handleDisconnectCalendar}
                disabled={calendarActionLoading}
                className="px-4 py-2 text-sm font-medium text-red-600 border border-red-300 dark:border-red-700 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg disabled:opacity-50"
              >
                Disconnect
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {connection?.lastSyncError && (
              <p className="text-sm text-red-600 dark:text-red-400">
                {connection.lastSyncError}
              </p>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Assign calendar events to category
              </label>

              <select
                value={selectedCategoryId}
                onChange={(event) => setSelectedCategoryId(event.target.value)}
                disabled={calendarActionLoading || categories.length === 0}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white px-3 py-2"
              >
                {categories.length === 0 ? (
                  <option value="">No categories available</option>
                ) : (
                  categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {categoryName(category)}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Default priority
              </label>

              <select
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as 'need' | 'want')
                }
                disabled={calendarActionLoading}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white px-3 py-2"
              >
                <option value="need">Need</option>
                <option value="want">Want</option>
              </select>
            </div>

            <button
              onClick={handleConnectCalendar}
              disabled={
                calendarActionLoading ||
                !selectedCategoryId ||
                categories.length === 0
              }
              className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {calendarActionLoading ? (
                <LoadingSpinner size="sm" />
              ) : (
                <>
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.05 5.05 0 0 1-2.2 3.31v2.77h3.57c2.09-1.92 3.27-4.74 3.27-8.09z" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.28-1.93-6.15-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
                    <path d="M5.85 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.67-2.84z" />
                    <path d="M12 4.37c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.53 10.53 0 0 0 12 0 11 11 0 0 0 2.18 7.06l3.67 2.84C6.72 7.3 9.14 4.37 12 4.37z" />
                  </svg>
                  Connect Google Calendar
                </>
              )}
            </button>

            <p className="text-xs text-gray-500 dark:text-gray-400">
              Time Budget will only request read access to your calendar events.
              You can disconnect at any time.
            </p>
          </div>
        )}
      </div>

      {/* Account Actions */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm space-y-4">
        <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">
          Account Actions
        </h2>

        <div className="flex items-center justify-between py-3 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h3 className="text-sm font-medium text-gray-900 dark:text-white">
              Sign Out
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Sign out of your account
            </p>
          </div>

          <button
            onClick={handleLogout}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors disabled:opacity-50"
          >
            {loading ? <LoadingSpinner size="sm" /> : 'Sign Out'}
          </button>
        </div>

        <div className="flex items-center justify-between py-3">
          <div>
            <h3 className="text-sm font-medium text-red-600 dark:text-red-400">
              Delete Account
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Permanently delete your account and all data
            </p>
          </div>

          <button
            onClick={() => setShowDeleteConfirm(true)}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors disabled:opacity-50"
          >
            Delete
          </button>
        </div>
      </div>

      {/* Delete Confirmation */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/70 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-md w-full p-6">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              Delete Account
            </h3>

            <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
              Are you sure you want to delete your account? This action cannot
              be undone. All your activities, categories, and data will be
              permanently deleted.
            </p>

            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                disabled={loading}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                onClick={handleDeleteAccount}
                disabled={loading}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50 flex items-center gap-2"
              >
                {loading && <LoadingSpinner size="sm" />}
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProfilePage;

