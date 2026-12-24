import { collection, addDoc } from 'firebase/firestore';
import { db, auth } from './firebase';
import { describePath } from '../utils/sitePages';

// This file only records activity and is loaded on every page. Reading the
// numbers back for the admin page lives in analyticsData.ts.

export type AnalyticsEventType =
  | 'page_view'
  | 'guide_view'
  | 'guide_section'
  | 'packing_save'
  | 'packing_toggle'
  | 'blog_read'
  | 'blog_complete'
  | 'blog_search'
  | 'blog_filter'
  | 'document_open'
  | 'map_view'
  | 'gallery_view'
  | 'reaction'
  | 'comment'
  | 'admin_action'
  | 'auth_event';

export type AnalyticsCategory =
  | 'traffic'
  | 'guide'
  | 'packing'
  | 'blog'
  | 'map'
  | 'gallery'
  | 'admin'
  | 'engagement';

export interface AnalyticsEvent {
  id?: string;
  type: AnalyticsEventType;
  category: AnalyticsCategory;
  title: string;
  path: string;
  /**
   * Anything beyond the basic fields goes in here. The top-level fields stay as
   * they are because the live Firestore rules may check them.
   */
  details: Record<string, unknown>;
  sessionId: string;
  userId: string | null;
  device: 'mobile' | 'desktop';
  browser: string;
  createdAt: string;
  timestamp: number;
}

export interface AdminAuditEntry {
  id?: string;
  action: string;
  performedBy: string;
  performerEmail: string;
  targetId?: string;
  targetType?: string;
  details?: Record<string, unknown>;
  createdAt: string;
  timestamp: number;
}

/** A visit ends after this long without activity. The admin page uses the same limit. */
export const VISIT_IDLE_MS = 30 * 60 * 1000;

// -------------------------------------------------------------
// What to leave out
// -------------------------------------------------------------

/**
 * Skips crawlers, local development and Vercel preview builds, which all share
 * the live database. Previews are named <project>-git-<branch>-<scope> or
 * <project>-<9 character hash>-<scope>.
 */
function shouldTrack(): boolean {
  if (navigator.webdriver || /bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent)) {
    return false;
  }
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return false;
  return !(host.endsWith('.vercel.app') && /-git-|-[a-z0-9]{9}-/.test(host));
}

// -------------------------------------------------------------
// Device & visit helpers
// -------------------------------------------------------------

function getDeviceType(): 'mobile' | 'desktop' {
  return window.innerWidth < 768 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)
    ? 'mobile'
    : 'desktop';
}

function getBrowserInfo(): string {
  const ua = navigator.userAgent;
  if (ua.includes('Instagram')) return 'Instagram app';
  if (/FBAN|FBAV/.test(ua)) return 'Facebook app';
  if (ua.includes('Firefox') || ua.includes('FxiOS')) return 'Firefox';
  if (ua.includes('SamsungBrowser')) return 'Samsung Internet';
  if (ua.includes('Opera') || ua.includes('OPR')) return 'Opera';
  if (ua.includes('Edge') || ua.includes('Edg')) return 'Edge';
  if (ua.includes('Chrome') || ua.includes('CriOS')) return 'Chrome';
  if (ua.includes('Safari')) return 'Safari';
  return 'Browser';
}

/** Calendar day in the visitor's time zone, as YYYY-MM-DD. */
function toDayKey(time: number): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

let referrerUsed = false;

/** Where the visit came from: a campaign tag, the referring site, or 'direct'. */
function getVisitSource(): string {
  // The referrer belongs to the page load, so it only explains the first visit in this tab.
  if (referrerUsed) return 'direct';
  referrerUsed = true;

  const campaignSource = new URLSearchParams(window.location.search).get('utm_source');
  if (campaignSource) return campaignSource.toLowerCase().slice(0, 60);

  const browser = getBrowserInfo();
  if (browser === 'Instagram app') return 'instagram.com';
  if (browser === 'Facebook app') return 'facebook.com';

  try {
    const host = new URL(document.referrer).hostname.replace(/^www\./, '');
    return host && host !== window.location.hostname.replace(/^www\./, '') ? host : 'direct';
  } catch {
    return 'direct';
  }
}

// Used when the browser blocks storage, so one visit still counts as one.
let memoryVisit = { id: '', lastSeen: 0 };

/**
 * Returns the current visit and, on its first event, how it started.
 *
 * Unique visitors are counted without giving anyone an ID: each visit records
 * the day of that browser's previous visit, so a visitor is new to a date range
 * when their previous visit was before it.
 */
function touchVisit(now: number): { sessionId: string; start: Record<string, unknown> } {
  let visit = memoryVisit;
  try {
    const id = sessionStorage.getItem('gc_session_id');
    if (id) visit = { id, lastSeen: Number(sessionStorage.getItem('gc_session_seen')) || 0 };
  } catch {
    // Storage blocked: carry on with the in-memory visit.
  }

  const isNew = !visit.id || now - visit.lastSeen > VISIT_IDLE_MS;
  const sessionId = isNew
    ? `sess_${Math.random().toString(36).substring(2, 11)}_${now}`
    : visit.id;

  memoryVisit = { id: sessionId, lastSeen: now };
  try {
    sessionStorage.setItem('gc_session_id', sessionId);
    sessionStorage.setItem('gc_session_seen', String(now));
  } catch {
    // Storage blocked.
  }

  if (!isNew) return { sessionId, start: {} };

  const start: Record<string, unknown> = { visitStart: true, source: getVisitSource() };
  try {
    start.previousVisit = localStorage.getItem('gc_last_visit');
    localStorage.setItem('gc_last_visit', toDayKey(now));
  } catch {
    // Without storage we can't tell a new visitor from a returning one.
  }
  return { sessionId, start };
}

/** Firestore rejects undefined values, which would lose the whole event. */
function cleanDetails(details: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(details)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 300) : value]),
  );
}

/** Waits for Firebase to restore a saved login, but never holds an event back for long. */
function authRestored(): Promise<unknown> {
  return Promise.race([
    auth.authStateReady(),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
}

// -------------------------------------------------------------
// Tracking
// -------------------------------------------------------------

export async function trackActivity(
  type: AnalyticsEventType,
  category: AnalyticsCategory,
  title: string,
  path: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    if (!shouldTrack()) return;
    const now = Date.now();
    const { sessionId, start } = touchVisit(now);
    const event = {
      type,
      category,
      title: title.slice(0, 200),
      path: path || window.location.pathname,
      details: cleanDetails({ ...details, ...start }),
      sessionId,
      device: getDeviceType(),
      browser: getBrowserInfo(),
      createdAt: new Date(now).toISOString(),
      timestamp: now,
      // Emails are no longer stored. The field stays, empty, as it always was for guests.
      userEmail: null,
    };

    await authRestored();
    await addDoc(collection(db, 'analytics_events'), {
      ...event,
      userId: auth.currentUser?.uid ?? null,
    });
  } catch (err) {
    // Analytics must never get in the way of the site.
    console.debug('[Analytics] Tracking error:', err);
  }
}

let lastTrackedPath = '';
let lastTrackedTime = 0;

export function trackPageView(path: string): void {
  const now = Date.now();
  if (path === lastTrackedPath && now - lastTrackedTime < 1500) {
    return; // Ignore rapid duplicate hits
  }
  lastTrackedPath = path;
  lastTrackedTime = now;
  void trackActivity('page_view', 'traffic', describePath(path).label, path);
}

let lastAdminChange = 0;

/** When someone last changed content in this tab, so the admin page knows its numbers are stale. */
export function getLastAdminChange(): number {
  return lastAdminChange;
}

export async function logAdminAudit(
  action: string,
  targetType?: string,
  targetId?: string,
  details?: Record<string, unknown>,
): Promise<void> {
  lastAdminChange = Date.now();
  const user = auth.currentUser;

  try {
    const entry: AdminAuditEntry = {
      action,
      performedBy: user?.displayName || user?.email || 'Admin',
      performerEmail: user?.email || 'unknown',
      targetId: targetId || '',
      targetType: targetType || '',
      details: cleanDetails(details || {}),
      createdAt: new Date(lastAdminChange).toISOString(),
      timestamp: lastAdminChange,
    };
    await addDoc(collection(db, 'admin_audit_log'), entry);
  } catch (err) {
    // Only admins may write to the audit log, so for other staff the activity below is the record.
    console.warn('Error recording admin audit log:', err);
  }

  await trackActivity('admin_action', 'admin', `Admin action: ${action}`, window.location.pathname, {
    ...details,
    targetType,
    targetId,
  });
}
