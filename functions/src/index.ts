import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

initializeApp();

const db = getFirestore();
const REGION = 'us-central1';
const PROJECT_ID =
  process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'time-budget-6e563';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
const GOOGLE_CLIENT_ID = defineSecret('GOOGLE_CLIENT_ID');
const GOOGLE_CLIENT_SECRET = defineSecret('GOOGLE_CLIENT_SECRET');
const TOKEN_ENCRYPTION_KEY = defineSecret('TOKEN_ENCRYPTION_KEY');
const MAX_BATCH_WRITES = 400;

interface CalendarDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface CalendarEvent {
  id: string;
  summary?: string;
  status?: string;
  start?: CalendarDateTime;
  end?: CalendarDateTime;
}

interface CalendarEventsResponse {
  items?: CalendarEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
  error?: { message?: string };
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface ActivitySegment {
  scheduledDateLocal: string;
  daysOfWeek: number[];
  minutesPerDay: number;
  startTimeLocal: string | null;
  endTimeLocal: string | null;
}

interface OAuthState {
  uid: string;
  categoryId: string;
  priority: 'need' | 'want';
  timeZone: string;
  returnOrigin: string;
  expiresAt: Timestamp;
}

function callbackUri(): string {
  return `https://${REGION}-${PROJECT_ID}.cloudfunctions.net/googleCalendarOAuthCallback`;
}

function allowedReturnOrigins(): string[] {
  return [
    'http://localhost:5173',
    `https://${PROJECT_ID}.web.app`,
    `https://${PROJECT_ID}.firebaseapp.com`,
  ];
}

function encryptRefreshToken(token: string): string {
  const key = Buffer.from(TOKEN_ENCRYPTION_KEY.value(), 'hex');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be a 32-byte hexadecimal value.');
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [iv.toString('base64'), authTag.toString('base64'), ciphertext.toString('base64')].join('.');
}

function decryptRefreshToken(encryptedValue: string): string {
  const key = Buffer.from(TOKEN_ENCRYPTION_KEY.value(), 'hex');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be a 32-byte hexadecimal value.');
  }

  const [ivValue, authTagValue, ciphertextValue] = encryptedValue.split('.');
  if (!ivValue || !authTagValue || !ciphertextValue) {
    throw new Error('The stored Google refresh token is invalid. Reconnect Google Calendar.');
  }

  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivValue, 'base64'));
  decipher.setAuthTag(Buffer.from(authTagValue, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, 'base64')),
    decipher.final(),
  ]);

  return plaintext.toString('utf8');
}

function createAuthorizationUrl(state: string): string {
  const query = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID.value(),
    redirect_uri: callbackUri(),
    response_type: 'code',
    scope: CALENDAR_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`;
}

async function exchangeAuthorizationCode(code: string): Promise<TokenResponse> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID.value(),
      client_secret: GOOGLE_CLIENT_SECRET.value(),
      redirect_uri: callbackUri(),
      grant_type: 'authorization_code',
    }),
  });

  const payload = (await response.json()) as TokenResponse;
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description || payload.error || 'Google authorization code exchange failed.');
  }

  return payload;
}

async function refreshGoogleAccessToken(refreshToken: string): Promise<string> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID.value(),
      client_secret: GOOGLE_CLIENT_SECRET.value(),
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const payload = (await response.json()) as TokenResponse;
  if (!response.ok || !payload.access_token) {
    const message = payload.error_description || payload.error || 'Google access-token refresh failed.';
    throw new Error(payload.error ? `${payload.error}: ${message}` : message);
  }

  return payload.access_token;
}

function datePartsInTimeZone(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
}

function localDateKey(date: Date, timeZone: string): string {
  const parts = datePartsInTimeZone(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function localTime(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.hour}:${values.minute}`;
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function localDateTimeToUtc(dateTime: string, timeZone: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(dateTime);
  if (!match) {
    return new Date(dateTime);
  }

  const [, year, month, day, hour, minute, second = '0'] = match;
  const targetUtcValue = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second)
  );
  let guess = targetUtcValue;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const actualAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second)
    );
    guess += targetUtcValue - actualAsUtc;
  }

  return new Date(guess);
}

function parseGoogleDateTime(value: string, timeZone: string): Date {
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  return hasOffset ? new Date(value) : localDateTimeToUtc(value, timeZone);
}

function dateKeyWeekday(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function mapEventToSegments(event: CalendarEvent, userTimeZone: string): ActivitySegment[] {
  if (!event.start || !event.end) return [];

  if (event.start.date && event.end.date) {
    const segments: ActivitySegment[] = [];
    let dateKey = event.start.date;

    while (dateKey < event.end.date) {
      segments.push({
        scheduledDateLocal: dateKey,
        daysOfWeek: [dateKeyWeekday(dateKey)],
        minutesPerDay: 1440,
        startTimeLocal: null,
        endTimeLocal: null,
      });
      dateKey = addDaysToDateKey(dateKey, 1);
    }

    return segments;
  }

  if (!event.start.dateTime || !event.end.dateTime) return [];

  const eventTimeZone = event.start.timeZone || event.end.timeZone || userTimeZone;
  const eventStart = parseGoogleDateTime(event.start.dateTime, eventTimeZone);
  const eventEnd = parseGoogleDateTime(event.end.dateTime, eventTimeZone);
  if (Number.isNaN(eventStart.getTime()) || Number.isNaN(eventEnd.getTime()) || eventEnd <= eventStart) {
    return [];
  }

  const segments: ActivitySegment[] = [];
  let cursor = eventStart;

  while (cursor < eventEnd) {
    const dateKey = localDateKey(cursor, userTimeZone);
    const nextLocalDate = addDaysToDateKey(dateKey, 1);
    const nextMidnight = localDateTimeToUtc(`${nextLocalDate}T00:00:00`, userTimeZone);
    const segmentEnd = new Date(Math.min(eventEnd.getTime(), nextMidnight.getTime()));
    if (segmentEnd <= cursor) break;
    const minutes = Math.round((segmentEnd.getTime() - cursor.getTime()) / 60000);

    if (minutes > 0) {
      segments.push({
        scheduledDateLocal: dateKey,
        daysOfWeek: [dateKeyWeekday(dateKey)],
        minutesPerDay: minutes,
        startTimeLocal: localTime(cursor, userTimeZone),
        endTimeLocal: localTime(segmentEnd, userTimeZone),
      });
    }

    cursor = segmentEnd;
  }

  return segments;
}

async function deleteAllCalendarActivities(uid: string): Promise<void> {
  const entriesRef = db.collection('users').doc(uid).collection('planEntries');
  const snapshot = await entriesRef.where('source', '==', 'google-calendar').get();

  for (let offset = 0; offset < snapshot.docs.length; offset += MAX_BATCH_WRITES) {
    const batch = db.batch();
    snapshot.docs.slice(offset, offset + MAX_BATCH_WRITES).forEach((entry) => batch.delete(entry.ref));
    await batch.commit();
  }
}

async function deleteCalendarActivitiesForMissingEvents(
  uid: string,
  synchronizedEventIds: Set<string>
): Promise<void> {
  const entriesRef = db.collection('users').doc(uid).collection('planEntries');
  const snapshot = await entriesRef.where('source', '==', 'google-calendar').get();
  const staleEntries = snapshot.docs.filter(
    (entry) => !synchronizedEventIds.has(String(entry.data().sourceEventId || ''))
  );

  for (let offset = 0; offset < staleEntries.length; offset += MAX_BATCH_WRITES) {
    const batch = db.batch();
    staleEntries.slice(offset, offset + MAX_BATCH_WRITES).forEach((entry) => batch.delete(entry.ref));
    await batch.commit();
  }
}

async function upsertCalendarEvent(
  uid: string,
  event: CalendarEvent,
  categoryId: string,
  priority: 'need' | 'want',
  timeZone: string
): Promise<void> {
  if (!event.id) return;

  const entriesRef = db.collection('users').doc(uid).collection('planEntries');
  const existingSnapshot = await entriesRef.where('sourceEventId', '==', event.id).get();
  const existingCalendarEntries = existingSnapshot.docs.filter(
    (entry) => entry.data().source === 'google-calendar'
  );

  if (event.status === 'cancelled') {
    if (existingCalendarEntries.length > 0) {
      const deleteBatch = db.batch();
      existingCalendarEntries.forEach((entry) => deleteBatch.delete(entry.ref));
      await deleteBatch.commit();
    }
    return;
  }

  const segments = mapEventToSegments(event, timeZone);
  const existingByDate = new Map<string, typeof existingCalendarEntries[number]>();
  existingCalendarEntries.forEach((entry) => {
    const dateKey = String(entry.data().scheduledDateLocal || '');
    if (dateKey && !existingByDate.has(dateKey)) existingByDate.set(dateKey, entry);
  });

  const batch = db.batch();
  const retainedIds = new Set<string>();

  for (const segment of segments) {
    const existing = existingByDate.get(segment.scheduledDateLocal);
    const documentId = createHash('sha256')
      .update(`${event.id}|${segment.scheduledDateLocal}`)
      .digest('hex')
      .slice(0, 40);
    const entryRef = existing?.ref || entriesRef.doc(`gcal_${documentId}`);

    if (existing) retainedIds.add(existing.id);
    const createdAt = existing?.data().createdAt || FieldValue.serverTimestamp();

    batch.set(entryRef, {
      categoryId,
      label: event.summary?.trim() || 'Untitled event',
      priority,
      daysOfWeek: segment.daysOfWeek,
      minutesPerDay: segment.minutesPerDay,
      startTimeLocal: segment.startTimeLocal,
      endTimeLocal: segment.endTimeLocal,
      scheduledDateLocal: segment.scheduledDateLocal,
      source: 'google-calendar',
      sourceEventId: event.id,
      createdAt,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  existingCalendarEntries.forEach((entry) => {
    if (!retainedIds.has(entry.id)) batch.delete(entry.ref);
  });

  if (segments.length > 0 || existingCalendarEntries.length > 0) {
    await batch.commit();
  }
}

async function synchronizeCalendarUser(uid: string, forceFullSync = false): Promise<void> {
  const privateRef = db.collection('googleCalendarPrivate').doc(uid);
  const connectionRef = db.collection('googleCalendarConnections').doc(uid);
  const [privateSnapshot, connectionSnapshot] = await Promise.all([
    privateRef.get(),
    connectionRef.get(),
  ]);

  if (!privateSnapshot.exists || !connectionSnapshot.exists) return;

  const privateData = privateSnapshot.data() || {};
  const connection = connectionSnapshot.data() || {};
  const encryptedRefreshToken = String(privateData.refreshTokenEncrypted || '');
  if (!encryptedRefreshToken) throw new Error('Google refresh token is missing. Reconnect Google Calendar.');

  const refreshToken = decryptRefreshToken(encryptedRefreshToken);
  let accessToken: string;
  try {
    accessToken = await refreshGoogleAccessToken(refreshToken);
  } catch (error) {
    if (error instanceof Error && error.message.includes('invalid_grant')) {
      await connectionRef.set({
        status: 'reauthorization_required',
        lastSyncError: 'Google authorization expired. Reconnect Google Calendar.',
      }, { merge: true });
    }
    throw error;
  }
  let syncToken: string | undefined = forceFullSync ? undefined : String(privateData.syncToken || '') || undefined;

  const isFullSync = !syncToken;
  const synchronizedEventIds = new Set<string>();
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;

  do {
    const query = new URLSearchParams({
      singleEvents: 'true',
      showDeleted: 'true',
      maxResults: '2500',
    });
    if (syncToken) query.set('syncToken', syncToken);
    if (pageToken) query.set('pageToken', pageToken);

    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?${query.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (response.status === 410 && syncToken && !forceFullSync) {
      await synchronizeCalendarUser(uid, true);
      return;
    }

    const payload = (await response.json()) as CalendarEventsResponse;
    if (!response.ok) {
      throw new Error(payload.error?.message || `Google Calendar sync failed (${response.status}).`);
    }

    for (const event of payload.items || []) {
      if (event.id) synchronizedEventIds.add(event.id);
      await upsertCalendarEvent(
        uid,
        event,
        String(connection.categoryId),
        connection.priority === 'want' ? 'want' : 'need',
        String(connection.timeZone || 'UTC')
      );
    }

    nextSyncToken = payload.nextSyncToken || nextSyncToken;
    pageToken = payload.nextPageToken;
  } while (pageToken);

  const finalSyncToken = nextSyncToken || syncToken;
  if (!finalSyncToken) {
    throw new Error('Google Calendar did not return a sync token. Try connecting again.');
  }

  if (isFullSync) {
    await deleteCalendarActivitiesForMissingEvents(uid, synchronizedEventIds);
  }

  await privateRef.set({
    syncToken: finalSyncToken,
    lastSyncAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  await connectionRef.set({
    status: 'connected',
    lastSyncedAt: Timestamp.now(),
    lastSyncError: FieldValue.delete(),
  }, { merge: true });
}

async function consumeOAuthState(state: string): Promise<OAuthState | null> {
  const stateRef = db.collection('googleCalendarOAuthStates').doc(state);

  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(stateRef);
    if (!snapshot.exists) return null;

    const data = snapshot.data() as OAuthState;
    transaction.delete(stateRef);
    if (!data.expiresAt || data.expiresAt.toMillis() < Date.now()) return null;
    return data;
  });
}

export const startGoogleCalendarConnection = onCall(
  { region: REGION, secrets: [GOOGLE_CLIENT_ID] },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in before connecting Google Calendar.');

    const uid = request.auth.uid;
    const categoryId = String(request.data?.categoryId || '');
    const priority = request.data?.priority === 'want' ? 'want' : request.data?.priority === 'need' ? 'need' : null;
    const timeZone = String(request.data?.timeZone || 'UTC');
    const returnOrigin = String(request.data?.returnOrigin || '');

    if (!categoryId || !priority) {
      throw new HttpsError('invalid-argument', 'Choose a category and priority before connecting.');
    }
    if (!allowedReturnOrigins().includes(returnOrigin)) {
      throw new HttpsError('invalid-argument', 'This application URL is not configured for Google Calendar return redirects.');
    }

    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    } catch {
      throw new HttpsError('invalid-argument', 'The selected time zone is invalid.');
    }

    const categorySnapshot = await db.collection('users').doc(uid).collection('categories').doc(categoryId).get();
    if (!categorySnapshot.exists || categorySnapshot.data()?.archived === true) {
      throw new HttpsError('failed-precondition', 'Choose an active Time Budget category.');
    }

    const state = randomBytes(32).toString('hex');
    await db.collection('googleCalendarOAuthStates').doc(state).set({
      uid,
      categoryId,
      priority,
      timeZone,
      returnOrigin,
      expiresAt: Timestamp.fromMillis(Date.now() + 10 * 60 * 1000),
      createdAt: FieldValue.serverTimestamp(),
    });

    return { authorizationUrl: createAuthorizationUrl(state) };
  }
);

export const googleCalendarOAuthCallback = onRequest(
  {
    region: REGION,
    secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 540,
    memory: '512MiB',
  },
  async (request, response) => {
    const state = typeof request.query.state === 'string' ? request.query.state : '';
    if (!state) {
      response.status(400).send('Missing Google authorization state. Return to Time Budget and try connecting again.');
      return;
    }

    let oauthState: OAuthState | null = null;
    try {
      oauthState = await consumeOAuthState(state);
      if (!oauthState) {
        response.status(400).send('This Google authorization request expired. Return to Time Budget and try again.');
        return;
      }

      if (typeof request.query.error === 'string') {
        response.redirect(302, `${oauthState.returnOrigin}/?googleCalendar=cancelled`);
        return;
      }

      const code = typeof request.query.code === 'string' ? request.query.code : '';
      if (!code) throw new Error('Google did not return an authorization code.');

      const tokens = await exchangeAuthorizationCode(code);
      const privateRef = db.collection('googleCalendarPrivate').doc(oauthState.uid);
      const existingPrivate = await privateRef.get();
      const existingEncryptedToken = existingPrivate.data()?.refreshTokenEncrypted;
      const existingRefreshToken = !tokens.refresh_token && existingEncryptedToken
        ? decryptRefreshToken(String(existingEncryptedToken))
        : undefined;
      const refreshToken = tokens.refresh_token || existingRefreshToken;

      if (!refreshToken) {
        throw new Error('Google did not return a refresh token. Remove Time Budget from your Google Account connections and connect again.');
      }

      await privateRef.set({
        refreshTokenEncrypted: encryptRefreshToken(refreshToken),
        syncToken: null,
        calendarId: 'primary',
        timeZone: oauthState.timeZone,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      await db.collection('googleCalendarConnections').doc(oauthState.uid).set({
        provider: 'google-calendar',
        status: 'syncing',
        calendarId: 'primary',
        categoryId: oauthState.categoryId,
        priority: oauthState.priority,
        timeZone: oauthState.timeZone,
        connectedAt: Timestamp.now(),
        lastSyncError: FieldValue.delete(),
      }, { merge: true });

      await synchronizeCalendarUser(oauthState.uid, true);
      response.redirect(302, `${oauthState.returnOrigin}/?googleCalendar=connected`);
    } catch (error) {
      console.error('Google Calendar OAuth callback failed:', error);
      if (oauthState) {
        await db.collection('googleCalendarConnections').doc(oauthState.uid).set({
          provider: 'google-calendar',
          status: 'error',
          lastSyncError: error instanceof Error ? error.message : 'Google Calendar connection failed.',
        }, { merge: true }).catch(() => undefined);
        response.redirect(302, `${oauthState.returnOrigin}/?googleCalendar=error`);
        return;
      }

      response.status(500).send('Google Calendar connection failed. Return to Time Budget and try again.');
    }
  }
);

export const syncGoogleCalendarNow = onCall(
  {
    region: REGION,
    secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 300,
    memory: '512MiB',
  },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in before synchronizing Google Calendar.');

    try {
      await synchronizeCalendarUser(request.auth.uid);
      return { success: true };
    } catch (error) {
      console.error('Manual Google Calendar sync failed:', error);
      throw new HttpsError('internal', error instanceof Error ? error.message : 'Google Calendar synchronization failed.');
    }
  }
);

export const disconnectGoogleCalendar = onCall(
  {
    region: REGION,
    secrets: [TOKEN_ENCRYPTION_KEY],
  },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in before disconnecting Google Calendar.');

    const uid = request.auth.uid;
    const privateRef = db.collection('googleCalendarPrivate').doc(uid);
    const privateSnapshot = await privateRef.get();
    const encryptedToken = privateSnapshot.data()?.refreshTokenEncrypted;

    if (encryptedToken) {
      try {
        const refreshToken = decryptRefreshToken(String(encryptedToken));
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: refreshToken }),
        });
      } catch (error) {
        console.warn('Google token revocation did not complete:', error);
      }
    }

    await deleteAllCalendarActivities(uid);
    await Promise.all([
      privateRef.delete(),
      db.collection('googleCalendarConnections').doc(uid).delete(),
    ]);

    return { success: true };
  }
);

export const synchronizeConnectedCalendars = onSchedule(
  {
    region: REGION,
    schedule: 'every 15 minutes',
    timeZone: 'Etc/UTC',
    secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY],
    timeoutSeconds: 540,
    memory: '512MiB',
  },
  async () => {
    const connections = await db.collection('googleCalendarPrivate').get();

    for (const connection of connections.docs) {
      try {
        await synchronizeCalendarUser(connection.id);
      } catch (error) {
        console.error(`Google Calendar synchronization failed for user ${connection.id}:`, error);
        await db.collection('googleCalendarConnections').doc(connection.id).set({
          status: error instanceof Error && error.message.toLowerCase().includes('invalid_grant')
            ? 'reauthorization_required'
            : 'connected',
          lastSyncError: error instanceof Error ? error.message : 'Synchronization failed.',
        }, { merge: true }).catch(() => undefined);
      }
    }
  }
);
