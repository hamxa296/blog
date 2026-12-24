import { VISIT_IDLE_MS, type AnalyticsEvent } from '../services/analyticsService';
import type { PackingDoc, SiteComment } from '../services/analyticsData';
import type { GalleryPhoto, Post, UserProfile } from '../services/firebase';
import { describePath } from './sitePages';
import { toMillis } from './toMillis';

// Turns raw records into the numbers on the admin page. Nothing here reads the database.

// -------------------------------------------------------------
// Date ranges
// -------------------------------------------------------------

export type RangeKey = 'today' | '7d' | '30d' | '90d' | 'all';

export interface Period {
  range: RangeKey;
  start: number;
  end: number;
  /** The equally long stretch just before, up to the same time of day. Null for all time. */
  previous: { start: number; end: number } | null;
}

export interface Bucket {
  start: number;
  end: number;
  /** Short name for the axis. */
  label: string;
  /** Full name for tooltips and tables. */
  title: string;
}

const RANGE_DAYS: Record<Exclude<RangeKey, 'all'>, number> = { today: 1, '7d': 7, '30d': 30, '90d': 90 };

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(time: number, shiftDays = 0): number {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shiftDays).getTime();
}

function shiftDays(time: number, days: number): number {
  const d = new Date(time);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

function dayKey(time: number): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function getPeriod(range: RangeKey, now: number): Period {
  if (range === 'all') return { range, start: 0, end: now, previous: null };
  const days = RANGE_DAYS[range];
  const start = startOfDay(now, 1 - days);
  return {
    range,
    start,
    end: now,
    previous: { start: startOfDay(start, -days), end: shiftDays(now, -days) },
  };
}

/** Moves the start forward to where the data begins, so charts don't open on empty months. */
export function clampPeriod(period: Period, firstDataAt: number | null): Period {
  if (firstDataAt === null || firstDataAt <= period.start) return period;
  return { ...period, start: Math.min(startOfDay(firstDataAt), startOfDay(period.end)) };
}

const formatDay = (time: number) =>
  new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** `sparse` groups by week sooner, for things that happen a few times a week. */
export function getBuckets(period: Period, sparse = false): Bucket[] {
  const days = (period.end - period.start) / DAY_MS;
  const buckets: Bucket[] = [];
  let start = period.start;

  while (start < period.end) {
    const d = new Date(start);
    let end: number;
    let label = formatDay(start);
    let title: string;
    if (days <= 1.1) {
      end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
      label = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      title = `${label} to ${new Date(end).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    } else if (days <= (sparse ? 14 : 93)) {
      end = startOfDay(start, 1);
      title = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    } else if (days <= 400) {
      const daysToMonday = 7 - ((d.getDay() + 6) % 7);
      end = startOfDay(start, daysToMonday);
      title = `${label} to ${formatDay(Math.min(end - 1, period.end))}`;
    } else {
      end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      label = d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
      title = d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    }
    buckets.push({ start, end, label, title });
    start = end;
  }
  return buckets;
}

export function countByBucket(times: Array<number | null>, buckets: Bucket[]): number[] {
  const counts = buckets.map(() => 0);
  for (const time of times) {
    if (time === null) continue;
    const index = buckets.findIndex((bucket) => time >= bucket.start && time < bucket.end);
    if (index >= 0) counts[index]++;
  }
  return counts;
}

const inPeriod = (time: number | null, { start, end }: { start: number; end: number }) =>
  time !== null && time >= start && time <= end;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function tally(names: string[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

// -------------------------------------------------------------
// Visits
// -------------------------------------------------------------

export interface Visit {
  /** Oldest first. */
  events: AnalyticsEvent[];
  pageViews: AnalyticsEvent[];
  start: number;
  end: number;
  userId: string | null;
  isStaff: boolean;
  device: 'mobile' | 'desktop';
  browser: string;
  /** Null for visits from before the site recorded how a visit started. */
  origin: { source: string; previousVisit: string | null | undefined } | null;
}

export function getStaffIds(users: UserProfile[]): Set<string> {
  return new Set(
    users
      .filter((user) => user.isAdmin || ['admin', 'editor', 'moderator'].includes(user.role ?? ''))
      .map((user) => user.uid),
  );
}

export function buildVisits(events: AnalyticsEvent[], staffIds: Set<string>): Visit[] {
  const sessions = new Map<string, AnalyticsEvent[]>();
  for (const event of events) {
    const list = sessions.get(event.sessionId);
    if (list) list.push(event);
    else sessions.set(event.sessionId, [event]);
  }

  const visits: Visit[] = [];
  for (const session of sessions.values()) {
    session.sort((a, b) => a.timestamp - b.timestamp);
    // The first page view can come before the login is restored, so look at the whole session.
    const userId = session.find((event) => event.userId)?.userId ?? null;
    const isStaff =
      userId !== null &&
      (staffIds.has(userId) ||
        session.some((event) => event.type === 'admin_action' || describePath(event.path).area === 'staff'));

    let from = 0;
    for (let i = 1; i <= session.length; i++) {
      if (i < session.length && session[i].timestamp - session[i - 1].timestamp <= VISIT_IDLE_MS) continue;
      const part = session.slice(from, i);
      from = i;
      const opening = part.find((event) => event.details.visitStart === true)?.details;
      const previousVisit = opening?.previousVisit;
      visits.push({
        events: part,
        pageViews: part.filter((event) => event.type === 'page_view'),
        start: part[0].timestamp,
        end: part[part.length - 1].timestamp,
        userId,
        isStaff,
        device: part[0].device,
        browser: part[0].browser,
        origin: opening
          ? {
              source: typeof opening.source === 'string' ? opening.source : 'direct',
              previousVisit:
                previousVisit === null || typeof previousVisit === 'string' ? previousVisit : undefined,
            }
          : null,
      });
    }
  }
  return visits.sort((a, b) => b.start - a.start);
}

export function visitsIn(visits: Visit[], span: { start: number; end: number }): Visit[] {
  return visits.filter((visit) => inPeriod(visit.start, span));
}

// -------------------------------------------------------------
// Traffic
// -------------------------------------------------------------

export interface TrafficTotals {
  pageViews: number;
  visits: number;
  pagesPerVisit: number | null;
  /** Share of visits that saw one page only, 0 to 1. */
  singlePageShare: number | null;
  /** Median time between the first and last action, for visits with two or more page views. */
  medianVisitMs: number | null;
  signedInVisits: number;
  /** Distinct browsers. Null until visits carry the data for it. */
  visitors: { total: number; firstTime: number; countedSince: number } | null;
}

export function getTrafficTotals(visits: Visit[], periodStart: number): TrafficTotals {
  const withViews = visits.filter((visit) => visit.pageViews.length > 0);
  const pageViews = withViews.reduce((sum, visit) => sum + visit.pageViews.length, 0);
  const multiPage = withViews.filter((visit) => visit.pageViews.length > 1);

  const counted = visits.filter((visit) => visit.origin && visit.origin.previousVisit !== undefined);
  const firstDay = dayKey(periodStart);
  // Only a browser's first visit in the period has a previous visit from before it.
  const distinct = counted.filter((visit) => {
    const previous = visit.origin?.previousVisit;
    return previous === null || (typeof previous === 'string' && previous < firstDay);
  });

  return {
    pageViews,
    visits: withViews.length,
    pagesPerVisit: withViews.length ? pageViews / withViews.length : null,
    singlePageShare: withViews.length ? 1 - multiPage.length / withViews.length : null,
    medianVisitMs: median(multiPage.map((visit) => visit.end - visit.start)),
    signedInVisits: withViews.filter((visit) => visit.userId).length,
    visitors: counted.length
      ? {
          total: distinct.length,
          firstTime: distinct.filter((visit) => visit.origin?.previousVisit === null).length,
          countedSince: Math.min(...counted.map((visit) => visit.start)),
        }
      : null,
  };
}

export interface PageRow {
  key: string;
  label: string;
  views: number;
  visits: number;
  /** Visits that began on this page. */
  entrances: number;
}

export function getPageRows(visits: Visit[], articleTitles: Map<string, string>): PageRow[] {
  const rows = new Map<string, PageRow>();
  for (const visit of visits) {
    const seen = new Set<string>();
    visit.pageViews.forEach((event, index) => {
      const page = describePath(event.path);
      if (page.area === 'unknown') return;
      const row = rows.get(page.key) ?? {
        key: page.key,
        label: articleTitles.get(page.key.replace('/posts/', '')) ?? page.label,
        views: 0,
        visits: 0,
        entrances: 0,
      };
      row.views++;
      if (index === 0) row.entrances++;
      if (!seen.has(page.key)) row.visits++;
      seen.add(page.key);
      rows.set(page.key, row);
    });
  }
  return [...rows.values()].sort((a, b) => b.views - a.views);
}

export interface BrokenLinkRow {
  path: string;
  views: number;
  lastSeen: number;
}

export function getBrokenLinks(visits: Visit[]): BrokenLinkRow[] {
  const rows = new Map<string, BrokenLinkRow>();
  for (const event of visits.flatMap((visit) => visit.pageViews)) {
    const page = describePath(event.path);
    if (page.area !== 'unknown') continue;
    const row = rows.get(page.key) ?? { path: page.key, views: 0, lastSeen: 0 };
    row.views++;
    row.lastSeen = Math.max(row.lastSeen, event.timestamp);
    rows.set(page.key, row);
  }
  return [...rows.values()].sort((a, b) => b.views - a.views);
}

const SOURCE_NAMES: Array<[RegExp, string]> = [
  [/^direct$/, 'Direct or unknown'],
  [/(^|\.)google\.|googlequicksearchbox/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/duckduckgo\.com$/, 'DuckDuckGo'],
  [/instagram/, 'Instagram'],
  [/facebook|(^|\.)fb\./, 'Facebook'],
  [/whatsapp|^wa\.me$/, 'WhatsApp'],
  [/linkedin|^lnkd\.in$/, 'LinkedIn'],
  [/^(t\.co|(.*\.)?twitter\.com|(.*\.)?x\.com)$/, 'X (Twitter)'],
  [/youtube|^youtu\.be$/, 'YouTube'],
  [/reddit/, 'Reddit'],
  [/chatgpt|openai/, 'ChatGPT'],
];

export function getSourceName(source: string): string {
  return SOURCE_NAMES.find(([pattern]) => pattern.test(source))?.[1] ?? source;
}

/** Only covers visits that recorded where they came from. */
export function getSources(visits: Visit[]) {
  return tally(visits.flatMap((visit) => (visit.origin ? [getSourceName(visit.origin.source)] : [])));
}

export const getDevices = (visits: Visit[]) =>
  tally(visits.map((visit) => (visit.device === 'mobile' ? 'Phone or tablet' : 'Computer')));

export const getBrowsers = (visits: Visit[]) => tally(visits.map((visit) => visit.browser || 'Unknown'));

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const HOURS_PER_SLOT = 3;

/** Page views by weekday (rows, Monday first) and three-hour slot (columns). */
export function getBusyTimes(visits: Visit[]): number[][] {
  const grid = WEEKDAYS.map(() => Array<number>(24 / HOURS_PER_SLOT).fill(0));
  for (const event of visits.flatMap((visit) => visit.pageViews)) {
    const d = new Date(event.timestamp);
    grid[(d.getDay() + 6) % 7][Math.floor(d.getHours() / HOURS_PER_SLOT)]++;
  }
  return grid;
}

// -------------------------------------------------------------
// Articles
// -------------------------------------------------------------

export interface ArticleRow {
  id: string;
  title: string;
  author: string;
  genre: string;
  language: string;
  publishedAt: number | null;
  reads: number;
  /** Share of reads that reached the end, 0 to 1. Null when none could be measured. */
  finishRate: number | null;
  medianReadMs: number | null;
  comments: number;
}

export const getPublishedAt = (post: Post) =>
  post.status === 'approved'
    ? (toMillis(post.publishedAt) ?? toMillis(post.reviewedAt) ?? toMillis(post.createdAt))
    : null;

export function getArticleRows(
  posts: Post[],
  comments: SiteComment[],
  visits: Visit[],
  period: Period,
): ArticleRow[] {
  const stats = new Map<string, { reads: number; measured: number; finished: number; seconds: number[] }>();
  for (const visit of visits) {
    // Counted once per article per visit, so a reload isn't a second read.
    const opened = new Set<string>();
    const finished = new Set<string>();
    for (const event of visit.events) {
      const id = event.details.postId;
      if (typeof id !== 'string') continue;
      if (event.type === 'blog_read') opened.add(id);
      if (event.type === 'blog_complete' && !finished.has(id)) {
        finished.add(id);
        const row = stats.get(id) ?? { reads: 0, measured: 0, finished: 0, seconds: [] };
        const seconds = Number(event.details.seconds);
        if (seconds > 0) row.seconds.push(seconds);
        stats.set(id, row);
      }
    }
    for (const id of opened) {
      const row = stats.get(id) ?? { reads: 0, measured: 0, finished: 0, seconds: [] };
      row.reads++;
      // Older visits couldn't report reaching the end, so they don't count against the rate.
      if (visit.origin) row.measured++;
      if (visit.origin && finished.has(id)) row.finished++;
      stats.set(id, row);
    }
  }

  const commentCounts = new Map<string, number>();
  for (const comment of comments) {
    if (!inPeriod(toMillis(comment.createdAt), period)) continue;
    commentCounts.set(comment.postId, (commentCounts.get(comment.postId) ?? 0) + 1);
  }

  return posts
    .filter((post) => post.status === 'approved' && post.id)
    .map((post) => {
      const id = post.id as string;
      const row = stats.get(id);
      const medianSeconds = median(row?.seconds ?? []);
      return {
        id,
        title: post.title || 'Untitled',
        author: post.authorName || 'Unknown',
        genre: post.genre || 'None',
        language: post.language === 'ur' ? 'Urdu' : 'English',
        publishedAt: getPublishedAt(post),
        reads: row?.reads ?? 0,
        finishRate: row?.measured ? row.finished / row.measured : null,
        medianReadMs: medianSeconds === null ? null : medianSeconds * 1000,
        comments: commentCounts.get(id) ?? 0,
      };
    })
    .sort((a, b) => b.reads - a.reads);
}

export interface GroupRow {
  name: string;
  articles: number;
  reads: number;
  comments: number;
}

export function groupArticles(rows: ArticleRow[], by: 'genre' | 'author' | 'language'): GroupRow[] {
  const groups = new Map<string, GroupRow>();
  for (const row of rows) {
    const group = groups.get(row[by]) ?? { name: row[by], articles: 0, reads: 0, comments: 0 };
    group.articles++;
    group.reads += row.reads;
    group.comments += row.comments;
    groups.set(row[by], group);
  }
  return [...groups.values()].sort((a, b) => b.reads - a.reads || b.articles - a.articles);
}

export interface SearchRow {
  term: string;
  searches: number;
  /** Articles found the last time someone searched for it. Null for older searches. */
  results: number | null;
}

export function getSearches(visits: Visit[]): SearchRow[] {
  const rows = new Map<string, SearchRow & { lastAt: number }>();
  for (const event of visits.flatMap((visit) => visit.events)) {
    if (event.type !== 'blog_search' || typeof event.details.searchTerm !== 'string') continue;
    const term = event.details.searchTerm.trim().toLowerCase();
    if (!term) continue;
    const row = rows.get(term) ?? { term, searches: 0, results: null, lastAt: 0 };
    row.searches++;
    if (typeof event.details.results === 'number' && event.timestamp >= row.lastAt) {
      row.results = event.details.results;
      row.lastAt = event.timestamp;
    }
    rows.set(term, row);
  }
  return [...rows.values()].sort((a, b) => b.searches - a.searches);
}

export function getDocumentOpens(visits: Visit[]) {
  return tally(
    visits
      .flatMap((visit) => visit.events)
      .filter((event) => event.type === 'document_open')
      .map((event) => String(event.details.document ?? event.title)),
  );
}

// -------------------------------------------------------------
// Editorial
// -------------------------------------------------------------

export interface WaitingRow {
  id: string;
  title: string;
  author: string;
  editor: string;
  waitingSince: number | null;
}

export interface EditorRow {
  id: string;
  name: string;
  open: number;
  approved: number;
  sentBack: number;
  rejected: number;
}

export function getEditorial(posts: Post[], period: Period) {
  const byStatus = tally(posts.map((post) => post.status));
  const waiting: WaitingRow[] = posts
    .filter((post) => post.status === 'pending' || post.status === 'under_review')
    .map((post) => ({
      id: post.id ?? '',
      title: post.title || 'Untitled',
      author: post.authorName || 'Unknown',
      editor: post.assignedEditorName || 'Nobody yet',
      waitingSince: toMillis(post.assignedAt) ?? toMillis(post.updatedAt) ?? toMillis(post.createdAt),
    }))
    .sort((a, b) => (a.waitingSince ?? 0) - (b.waitingSince ?? 0));

  const editors = new Map<string, EditorRow>();
  const editorRow = (id: string, name: string | undefined) => {
    const row = editors.get(id) ?? { id, name: '', open: 0, approved: 0, sentBack: 0, rejected: 0 };
    if (!row.name && name) row.name = name;
    editors.set(id, row);
    return row;
  };

  const decisionTimes: number[] = [];
  for (const post of posts) {
    if (post.assignedEditorId && (post.status === 'pending' || post.status === 'under_review')) {
      editorRow(post.assignedEditorId, post.assignedEditorName).open++;
    }
    const publishedAt = getPublishedAt(post);
    if (post.reviewedBy && inPeriod(publishedAt, period)) {
      editorRow(post.reviewedBy, post.reviewedByName).approved++;
    }
    for (const entry of post.feedbackHistory ?? []) {
      if (!entry.editorId || !inPeriod(toMillis(entry.createdAt), period)) continue;
      const row = editorRow(entry.editorId, entry.editorName);
      if (entry.statusSnapshot === 'rejected') row.rejected++;
      else row.sentBack++;
    }
    const assignedAt = toMillis(post.assignedAt);
    const reviewedAt = toMillis(post.reviewedAt);
    if (assignedAt !== null && reviewedAt !== null && reviewedAt > assignedAt && inPeriod(reviewedAt, period)) {
      decisionTimes.push(reviewedAt - assignedAt);
    }
  }

  const editorRows = [...editors.values()]
    .map((row) => ({ ...row, name: row.name || 'Unknown editor' }))
    .sort((a, b) => b.approved + b.sentBack + b.rejected - (a.approved + a.sentBack + a.rejected));
  const sum = (key: 'approved' | 'sentBack' | 'rejected') =>
    editorRows.reduce((total, row) => total + row[key], 0);

  return {
    byStatus: new Map(byStatus.map(({ name, count }) => [name, count])),
    waiting,
    editors: editorRows,
    startedAt: posts.filter((post) => post.status !== 'draft').map((post) => toMillis(post.createdAt)),
    publishedAt: posts.map(getPublishedAt),
    published: posts.filter((post) => inPeriod(getPublishedAt(post), period)).length,
    sentBack: sum('sentBack'),
    rejected: sum('rejected'),
    medianDecisionMs: median(decisionTimes),
  };
}

// -------------------------------------------------------------
// Community
// -------------------------------------------------------------

export const countIn = (times: Array<number | null>, span: { start: number; end: number }) =>
  times.filter((time) => inPeriod(time, span)).length;

export const getJoinDates = (users: UserProfile[]) => users.map((user) => toMillis(user.createdAt));

export const getRoles = (users: UserProfile[]) =>
  tally(users.map((user) => (user.isAdmin ? 'admin' : user.role || 'author')));

export function getPhotoCounts(photos: GalleryPhoto[]) {
  const count = (status: GalleryPhoto['status']) => photos.filter((photo) => photo.status === status).length;
  return { pending: count('pending'), approved: count('approved'), rejected: count('rejected') };
}

export function getCommenters(comments: SiteComment[], period: Period) {
  const names = new Map<string, string>();
  const ids = comments
    .filter((comment) => inPeriod(toMillis(comment.createdAt), period))
    .map((comment) => {
      const id = comment.authorId || comment.authorName || 'unknown';
      names.set(id, comment.authorName || 'No name');
      return id;
    });
  return tally(ids).map(({ name: id, count }) => ({ id, name: names.get(id) ?? 'No name', count }));
}

// -------------------------------------------------------------
// Guide and packing lists
// -------------------------------------------------------------

/** Opened guide sections, taken from the address so that shared links count too. */
export function getGuideSections(visits: Visit[]) {
  return tally(
    visits
      .flatMap((visit) => visit.pageViews)
      .flatMap((event) => {
        const [path, search] = event.path.split('?');
        const section = path === '/guide' ? new URLSearchParams(search).get('section') : null;
        return section ? [section] : [];
      }),
  );
}

export interface PackingItem {
  id: string;
  label: string;
  category: string;
}

export function getPacking(lists: PackingDoc[], items: PackingItem[]) {
  const started = lists.filter((list) => list.checkedIds.length > 0);
  const known = new Set(items.map((item) => item.id));
  const share = (list: PackingDoc) =>
    items.length ? list.checkedIds.filter((id) => known.has(id)).length / items.length : 0;

  const bands = [
    { name: 'Under 25%', count: 0 },
    { name: '25% to 49%', count: 0 },
    { name: '50% to 74%', count: 0 },
    { name: '75% or more', count: 0 },
  ];
  for (const list of started) bands[Math.min(3, Math.floor(share(list) * 4))].count++;

  return {
    total: started.length,
    averageShare: started.length
      ? started.reduce((sum, list) => sum + share(list), 0) / started.length
      : null,
    bands,
    items: items
      .map((item) => ({
        ...item,
        packedBy: started.filter((list) => list.checkedIds.includes(item.id)).length,
      }))
      .sort((a, b) => b.packedBy - a.packedBy),
    students: started
      .map((list) => ({
        userId: list.userId,
        packed: list.checkedIds.filter((id) => known.has(id)).length,
        share: share(list),
        lastUpdated: list.lastUpdated,
      }))
      .sort((a, b) => (b.lastUpdated ?? 0) - (a.lastUpdated ?? 0)),
  };
}
