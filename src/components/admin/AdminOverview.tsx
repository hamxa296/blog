import { useCallback, useMemo } from 'react';
import { loadEvents, loadSiteContent } from '../../services/analyticsData';
import {
  buildVisits,
  clampPeriod,
  countByBucket,
  getArticleRows,
  getBuckets,
  getEditorial,
  getPeriod,
  getPhotoCounts,
  getStaffIds,
  getTrafficTotals,
  visitsIn,
} from '../../utils/analyticsMetrics';
import { BarList, TrendChart } from './analytics/charts';
import { formatCount, formatDateTime, formatDuration } from './analytics/format';
import { describeEvent, getPersonName } from './analytics/sections';
import { Columns, Empty, LoadProblem, Section, Stat, Stats, TEXT_BUTTON, getChange } from './analytics/ui';
import { useSource } from './analytics/useSource';

interface AdminOverviewProps {
  isAdmin: boolean;
  role: string | null;
  refreshKey: number;
  onOpenTab: (tab: 'analytics' | 'posts' | 'gallery') => void;
}

export default function AdminOverview({ isAdmin, role, refreshKey, onOpenTab }: AdminOverviewProps) {
  const load = useCallback(
    async (fresh: boolean) => {
      const since = getPeriod('7d', Date.now()).previous?.start ?? 0;
      const [events, content] = await Promise.all([
        // Visit data is for admins only, so don't ask for it on anyone else's behalf.
        isAdmin ? loadEvents(since, 5000, fresh) : null,
        loadSiteContent(fresh),
      ]);
      const now = Date.now();
      return { events, content, now, period: getPeriod('7d', now) };
    },
    [isAdmin],
  );
  const { result, loading } = useSource(load, refreshKey);

  const traffic = useMemo(() => {
    if (!result?.events?.ok) return null;
    const { content, period } = result;
    const { events } = result.events.data;
    const staffIds = content.users.ok ? getStaffIds(content.users.data) : new Set<string>();
    const all = buildVisits(events, staffIds).filter((visit) => !visit.isStaff);
    const coveredFrom = events.length ? events[events.length - 1].timestamp : null;
    const visits = visitsIn(all, period);
    const buckets = getBuckets(clampPeriod(period, coveredFrom));
    const { previous } = period;
    const posts = content.posts.ok ? content.posts.data : [];
    const titles = new Map(posts.map((post) => [post.id ?? '', post.title]));
    const names = new Map(
      content.users.ok ? content.users.data.map((user) => [user.uid, user.displayName || user.email]) : [],
    );
    return {
      totals: getTrafficTotals(visits, period.start),
      before:
        previous && coveredFrom !== null && coveredFrom <= previous.start
          ? getTrafficTotals(visitsIn(all, previous), previous.start)
          : null,
      buckets,
      views: countByBucket(visits.flatMap((visit) => visit.pageViews.map((event) => event.timestamp)), buckets),
      visits: countByBucket(visits.filter((visit) => visit.pageViews.length).map((visit) => visit.start), buckets),
      topArticles: getArticleRows(posts, [], visits, period)
        .filter((row) => row.reads > 0)
        .map((row) => ({ name: row.title, count: row.reads })),
      latest: all
        .flatMap((visit) =>
          visit.events.map((event) => ({
            id: event.id,
            time: event.timestamp,
            what: describeEvent(event, titles),
            who: getPersonName(visit.userId, names),
          })),
        )
        .sort((a, b) => b.time - a.time)
        .slice(0, 5),
    };
  }, [result]);

  if (!result) return <Empty>Loading…</Empty>;

  const { content, now, period } = result;
  const editorial = content.posts.ok ? getEditorial(content.posts.data, period) : null;
  const photos = content.photos.ok ? getPhotoCounts(content.photos.data) : null;
  const oldestWait = editorial?.waiting[0]?.waitingSince;

  return (
    <div className={`space-y-8 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className="text-2xl font-bold text-white">{isAdmin ? 'The last 7 days' : 'Overview'}</h2>
        {isAdmin && (
          <button type="button" className={TEXT_BUTTON} onClick={() => onOpenTab('analytics')}>
            Open analytics
          </button>
        )}
      </div>

      {result.events && <LoadProblem what="visits" result={result.events} />}
      <LoadProblem what="articles" result={content.posts} />
      <LoadProblem what="gallery photos" result={content.photos} />
      <LoadProblem what="members" result={content.users} />

      <Stats>
        {traffic && (
          <>
            <Stat
              label="Page views"
              value={formatCount(traffic.totals.pageViews)}
              change={getChange(traffic.totals.pageViews, traffic.before && traffic.before.pageViews)}
            />
            <Stat
              label="Visits"
              value={formatCount(traffic.totals.visits)}
              change={getChange(traffic.totals.visits, traffic.before && traffic.before.visits)}
            />
          </>
        )}
        {editorial && (
          <>
            <Stat
              label="Published articles"
              value={formatCount(editorial.byStatus.get('approved') ?? 0)}
              note={`${formatCount(editorial.published)} in the last 7 days`}
            />
            <Stat
              label="Articles waiting for review"
              value={formatCount(editorial.waiting.length)}
              note={
                <>
                  {oldestWait ? <span className="block">Longest wait {formatDuration(now - oldestWait)}</span> : null}
                  <button type="button" className={TEXT_BUTTON} onClick={() => onOpenTab('posts')}>
                    Open articles
                  </button>
                </>
              }
            />
          </>
        )}
        {photos && (
          <Stat
            label="Photos waiting for approval"
            value={formatCount(photos.pending)}
            note={
              <button type="button" className={TEXT_BUTTON} onClick={() => onOpenTab('gallery')}>
                Open gallery
              </button>
            }
          />
        )}
        {content.users.ok && <Stat label="Members" value={formatCount(content.users.data.length)} />}
      </Stats>

      {traffic && (
        <>
          <Section title="Visits this week" note="Staff visits are left out.">
            <TrendChart
              caption="Page views and visits over the last 7 days"
              buckets={traffic.buckets}
              series={[
                { name: 'Page views', values: traffic.views },
                { name: 'Visits', values: traffic.visits },
              ]}
              csvName="last-7-days"
            />
          </Section>
          <Columns>
            <Section title="Most read this week">
              <BarList rows={traffic.topArticles} empty="No articles read this week." limit={5} />
            </Section>
            <Section title="Latest activity">
              {traffic.latest.length === 0 ? (
                <Empty>No activity yet.</Empty>
              ) : (
                <ul className="space-y-3 text-sm">
                  {traffic.latest.map((item) => (
                    <li key={item.id}>
                      <div className="text-white [overflow-wrap:anywhere]">{item.what}</div>
                      <div className="text-[#B3CFE5]/75">
                        {item.who}, {formatDateTime(item.time)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </Columns>
        </>
      )}

      <Section title="What each role can do" note={`You are signed in as ${role ?? 'a guest'}.`}>
        <ul className="list-disc space-y-2 pl-5 text-sm text-[#d9e6f2]">
          <li><strong className="text-white">Admins</strong> have full access to analytics, article review queues, user roles, guide edits, and the audit log.</li>
          <li><strong className="text-white">Editors</strong> can moderate and edit all posts, approve gallery photos, and moderate comments.</li>
          <li><strong className="text-white">Moderators</strong> can approve gallery photos and delete comments.</li>
          <li><strong className="text-white">Authors</strong> can submit their own posts for approval and edit their own articles.</li>
        </ul>
      </Section>
    </div>
  );
}
