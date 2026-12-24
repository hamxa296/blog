import {
  collection,
  collectionGroup,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  auth,
  db,
  getAllComments,
  getAllPosts,
  getAllUsers,
  getContactMessages,
  getGalleryPhotos,
  type ContactMessage,
  type GalleryPhoto,
  type Post,
  type UserProfile,
} from './firebase';
import {
  getLastAdminChange,
  type AdminAuditEntry,
  type AnalyticsCategory,
  type AnalyticsEvent,
  type AnalyticsEventType,
} from './analyticsService';
import { toMillis } from '../utils/toMillis';

// Reads everything the admin page shows. Each source loads on its own, so when
// the database refuses one, the rest still show and the page can say which is missing.

export type Loaded<T> = { ok: true; data: T } | { ok: false; denied: boolean };

export interface SiteComment {
  id: string;
  postId: string;
  authorId: string;
  authorName?: string;
  content: string;
  createdAt: unknown;
}

export interface PackingDoc {
  userId: string;
  checkedIds: string[];
  lastUpdated: number | null;
}

export interface SiteContent {
  posts: Loaded<Post[]>;
  comments: Loaded<SiteComment[]>;
  users: Loaded<UserProfile[]>;
  photos: Loaded<GalleryPhoto[]>;
}

export interface EventWindow {
  /** Newest first. */
  events: AnalyticsEvent[];
  /** True when nothing older is left in the database. */
  complete: boolean;
}

// -------------------------------------------------------------
// Shared helpers
// -------------------------------------------------------------

function failure(error: unknown): { ok: false; denied: boolean } {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  const text = typeof error === 'string' ? error : message || '';
  return { ok: false, denied: code === 'permission-denied' || /permission|matching allow/i.test(text) };
}

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; result: Promise<Loaded<unknown>> }>();
let cacheOwner: string | null = null;

/** Drops everything held in memory when a different account signs in. */
function checkOwner() {
  const uid = auth.currentUser?.uid ?? null;
  if (uid === cacheOwner) return;
  cacheOwner = uid;
  cache.clear();
  resetEvents();
}

/** Reuses a result for five minutes, or until someone changes content or presses Refresh. */
function cached<T>(key: string, fresh: boolean, load: () => Promise<T>): Promise<Loaded<T>> {
  checkOwner();
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS && hit.at > getLastAdminChange()) {
    return hit.result as Promise<Loaded<T>>;
  }
  const result = load().then(
    (data): Loaded<T> => ({ ok: true, data }),
    (error): Loaded<T> => {
      console.warn(`[Analytics] Could not load ${key}:`, error);
      cache.delete(key);
      return failure(error);
    },
  );
  cache.set(key, { at: Date.now(), result });
  return result;
}

/** firebase.ts reports errors in the result instead of throwing them. */
function unwrap<T>(result: { success: boolean; error?: string }, data: T | undefined): T {
  if (!result.success || data === undefined) throw new Error(result.error || 'Unknown error');
  return data;
}

// -------------------------------------------------------------
// Site content
// -------------------------------------------------------------

export async function loadSiteContent(fresh = false): Promise<SiteContent> {
  const [posts, comments, users, photos] = await Promise.all([
    cached('posts', fresh, async () => {
      const res = await getAllPosts();
      return unwrap(res, res.posts);
    }),
    cached('comments', fresh, async () => {
      const res = await getAllComments();
      return unwrap(res, res.comments as SiteComment[] | undefined);
    }),
    cached('users', fresh, async () => {
      const res = await getAllUsers();
      return unwrap(res, res.users);
    }),
    cached('photos', fresh, async () => {
      const res = await getGalleryPhotos('all');
      return unwrap(res, res.photos);
    }),
  ]);
  return { posts, comments, users, photos };
}

export function loadContactMessages(fresh = false): Promise<Loaded<ContactMessage[]>> {
  return cached('contact messages', fresh, async () => {
    const res = await getContactMessages();
    return unwrap(res, res.messages);
  });
}

export function loadPackingLists(fresh = false): Promise<Loaded<PackingDoc[]>> {
  return cached('packing lists', fresh, async () => {
    const snap = await getDocs(collectionGroup(db, 'packing'));
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const checked = (data.checkedItems ?? {}) as Record<string, unknown>;
      return {
        userId: docSnap.ref.parent.parent?.id ?? docSnap.id,
        checkedIds: Object.keys(checked).filter((id) => checked[id] === true),
        lastUpdated: toMillis(data.lastUpdated),
      };
    });
  });
}

const AUDIT_LIMIT = 300;

export function loadAuditLog(fresh = false): Promise<Loaded<AdminAuditEntry[]>> {
  return cached('audit log', fresh, async () => {
    const snap = await getDocs(
      query(collection(db, 'admin_audit_log'), orderBy('timestamp', 'desc'), limit(AUDIT_LIMIT)),
    );
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        action: String(data.action ?? ''),
        performedBy: String(data.performedBy ?? 'Admin'),
        performerEmail: String(data.performerEmail ?? ''),
        targetId: String(data.targetId ?? ''),
        targetType: String(data.targetType ?? ''),
        details: isRecord(data.details) ? data.details : {},
        createdAt: String(data.createdAt ?? ''),
        timestamp: Number(data.timestamp) || 0,
      };
    });
  });
}

// -------------------------------------------------------------
// Activity events
// -------------------------------------------------------------

const PAGE_SIZE = 500;

let events: AnalyticsEvent[] = [];
let oldestDoc: QueryDocumentSnapshot | null = null;
let complete = false;
let checkedAt = 0;
let eventQueue: Promise<unknown> = Promise.resolve();

function resetEvents() {
  events = [];
  oldestDoc = null;
  complete = false;
  checkedAt = 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Anyone can write an event, so nothing about its shape can be taken for granted. */
function toEvent(docSnap: QueryDocumentSnapshot): AnalyticsEvent {
  const data = docSnap.data();
  const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
  const timestamp = Number(data.timestamp) || 0;
  return {
    id: docSnap.id,
    type: text(data.type, 'page_view') as AnalyticsEventType,
    category: text(data.category, 'traffic') as AnalyticsCategory,
    title: text(data.title),
    path: text(data.path, '/'),
    details: isRecord(data.details) ? data.details : {},
    sessionId: text(data.sessionId) || docSnap.id,
    userId: text(data.userId) || null,
    device: data.device === 'mobile' ? 'mobile' : 'desktop',
    browser: text(data.browser, 'Unknown'),
    createdAt: new Date(timestamp).toISOString(),
    timestamp,
  };
}

/** One page of events, newest first. */
function fetchPage(from: number, after: QueryDocumentSnapshot | null): Promise<QuerySnapshot> {
  return getDocs(
    query(
      collection(db, 'analytics_events'),
      where('timestamp', '>=', from),
      // A faked date in the future would otherwise always come first.
      where('timestamp', '<=', Date.now()),
      orderBy('timestamp', 'desc'),
      ...(after ? [startAfter(after)] : []),
      limit(PAGE_SIZE),
    ),
  );
}

/** Adds the events recorded since the last load. */
async function loadNewer() {
  const known = new Set(events.map((event) => event.id));
  const added: AnalyticsEvent[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  for (;;) {
    const page = await fetchPage(events[0].timestamp, cursor);
    added.push(...page.docs.map(toEvent).filter((event) => !known.has(event.id)));
    if (page.size < PAGE_SIZE) break;
    cursor = page.docs[page.size - 1];
  }
  events = [...added, ...events];
}

/** Reads back in time until `since`, the start of the data, or the limit. */
async function loadOlder(since: number, maxEvents: number) {
  while (!complete && events.length < maxEvents) {
    if (events.length > 0 && events[events.length - 1].timestamp < since) return;
    const page = await fetchPage(0, oldestDoc);
    if (page.size > 0) oldestDoc = page.docs[page.size - 1];
    events = [...events, ...page.docs.map(toEvent)];
    complete = page.size < PAGE_SIZE;
  }
}

/**
 * Returns events back to `since`, reading only what isn't in memory yet. The
 * free Firestore plan allows 50,000 reads a day for the whole site, so the
 * admin page must not read the same events twice.
 */
export function loadEvents(
  since: number,
  maxEvents: number,
  fresh = false,
): Promise<Loaded<EventWindow>> {
  const run = async (): Promise<Loaded<EventWindow>> => {
    checkOwner();
    try {
      const stale = fresh || Date.now() - checkedAt > CACHE_MS;
      if (stale && events.length > 0) await loadNewer();
      if (stale) checkedAt = Date.now();
      await loadOlder(since, maxEvents);
      return { ok: true, data: { events, complete } };
    } catch (error) {
      console.warn('[Analytics] Could not load activity events:', error);
      return failure(error);
    }
  };
  // One load at a time, so two requests never fetch or append the same page.
  const result = eventQueue.then(run);
  eventQueue = result;
  return result;
}
