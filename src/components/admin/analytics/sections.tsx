import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  clampPeriod,
  countByBucket,
  countIn,
  getArticleRows,
  getBrokenLinks,
  getBrowsers,
  getBuckets,
  getBusyTimes,
  getCommenters,
  getDevices,
  getDocumentOpens,
  getEditorial,
  getGuideSections,
  getJoinDates,
  getPacking,
  getPageRows,
  getPhotoCounts,
  getPublishedAt,
  getRoles,
  getSearches,
  getSources,
  getTrafficTotals,
  groupArticles,
  visitsIn,
  type GroupRow,
  type Period,
  type Visit,
} from '../../../utils/analyticsMetrics';
import { describePath } from '../../../utils/sitePages';
import { toMillis } from '../../../utils/toMillis';
import type { AdminAuditEntry, AnalyticsEvent } from '../../../services/analyticsService';
import type { ContactMessage } from '../../../services/firebase';
import type { Loaded, PackingDoc, SiteContent } from '../../../services/analyticsData';
import { buildItemId, getDedupedPackingData, packingCategories } from '../../guide/guideData';
import { BarList, BusyTimes, TrendChart } from './charts';
import { formatCount, formatDate, formatDateTime, formatDuration, formatShare, humanize } from './format';
import { Choices, Columns, DataTable, Empty, LoadProblem, Section, Stat, Stats, getChange } from './ui';

const LINK = 'underline decoration-[#B3CFE5]/40 underline-offset-4 hover:decoration-white';

export interface VisitData {
  /** All loaded visits, already without staff if they are left out. */
  visits: Visit[];
  /** Earliest moment the visits cover, or null when there are none. */
  coveredFrom: number | null;
  period: Period;
}

/** The visits in the period before, or null when they aren't fully covered. */
function getPreviousVisits({ visits, coveredFrom, period }: VisitData): Visit[] | null {
  const { previous } = period;
  if (!previous || coveredFrom === null || coveredFrom > previous.start) return null;
  return visitsIn(visits, previous);
}

const earliest = (times: Array<number | null>): number | null => {
  const known = times.filter((time): time is number => time !== null);
  return known.length ? Math.min(...known) : null;
};

const listOf = <T,>(result: Loaded<T[]>): T[] => (result.ok ? result.data : []);

// -------------------------------------------------------------
// Traffic
// -------------------------------------------------------------

export function TrafficSection({ data, content }: { data: VisitData; content: SiteContent }) {
  const view = useMemo(() => {
    const visits = visitsIn(data.visits, data.period);
    const previousVisits = getPreviousVisits(data);
    const period = clampPeriod(data.period, data.coveredFrom);
    const buckets = getBuckets(period);
    const titles = new Map(listOf(content.posts).map((post) => [post.id ?? '', post.title]));
    return {
      visits,
      buckets,
      totals: getTrafficTotals(visits, period.start),
      before: previousVisits && getTrafficTotals(previousVisits, data.period.previous?.start ?? 0),
      viewsByBucket: countByBucket(visits.flatMap((visit) => visit.pageViews.map((event) => event.timestamp)), buckets),
      visitsByBucket: countByBucket(visits.filter((visit) => visit.pageViews.length).map((visit) => visit.start), buckets),
      pages: getPageRows(visits, titles),
      broken: getBrokenLinks(visits),
      sources: getSources(visits),
      busyTimes: getBusyTimes(visits),
    };
  }, [data, content.posts]);

  const { totals, before, visits } = view;
  const { visitors } = totals;
  const sourceTotal = view.sources.reduce((sum, source) => sum + source.count, 0);
  const visitorsArePartial = visitors !== null && visits.some((visit) => visit.start < visitors.countedSince);

  return (
    <div className="space-y-8">
      <Stats>
        <Stat label="Page views" value={formatCount(totals.pageViews)} change={getChange(totals.pageViews, before && before.pageViews)} />
        <Stat
          label="Visits"
          value={formatCount(totals.visits)}
          change={getChange(totals.visits, before && before.visits)}
          note={`${formatCount(totals.signedInVisits)} signed in`}
        />
        <Stat
          label="Visitors"
          value={visitors ? formatCount(visitors.total) : 'n/a'}
          note={
            visitors
              ? `${formatCount(visitors.firstTime)} for the first time${visitorsArePartial ? `, counted since ${formatDate(visitors.countedSince)}` : ''}`
              : 'Counting starts with new visits'
          }
        />
        <Stat label="Pages per visit" value={totals.pagesPerVisit === null ? 'n/a' : totals.pagesPerVisit.toFixed(1)} />
        <Stat label="Left after one page" value={formatShare(totals.singlePageShare)} note="Share of visits" />
        <Stat label="Typical visit" value={formatDuration(totals.medianVisitMs)} note="Median, visits with 2 or more pages" />
      </Stats>

      <Section title="Visits over time">
        <TrendChart
          caption="Page views and visits over time"
          buckets={view.buckets}
          series={[
            { name: 'Page views', values: view.viewsByBucket },
            { name: 'Visits', values: view.visitsByBucket },
          ]}
          csvName="traffic"
        />
      </Section>

      <Section title="Pages" note="“Started here” counts the visits that began on that page.">
        <DataTable
          caption="Page views by page"
          rows={view.pages}
          rowKey={(page) => page.key}
          columns={[
            {
              header: 'Page',
              value: (page) => page.label,
              render: (page) => (
                <Link to={page.key} className={LINK}>
                  {page.label}
                </Link>
              ),
            },
            { header: 'Address', value: (page) => page.key, wideOnly: true },
            { header: 'Views', value: (page) => page.views },
            { header: 'Visits', value: (page) => page.visits },
            { header: 'Started here', value: (page) => page.entrances, wideOnly: true },
          ]}
          empty="No page views in this date range."
          csvName="pages"
        />
      </Section>

      <Columns>
        <Section
          title="Where visitors come from"
          note={
            sourceTotal > 0 && sourceTotal < visits.length
              ? `Known for ${formatCount(sourceTotal)} of ${formatCount(visits.length)} visits. Older visits didn’t record it.`
              : 'To track a post or poster, add ?utm_source=name to the link you share.'
          }
        >
          <BarList rows={view.sources} of={sourceTotal} empty="Recorded from new visits on, so nothing to show yet." />
        </Section>
        <Section title="Busiest times" note="Page views by weekday, in three-hour blocks from the hour shown, in your time zone.">
          <BusyTimes grid={view.busyTimes} />
        </Section>
        <Section title="Devices">
          <BarList rows={getDevices(visits)} of={visits.length} empty="No visits in this date range." />
        </Section>
        <Section title="Browsers">
          <BarList rows={getBrowsers(visits)} of={visits.length} empty="No visits in this date range." />
        </Section>
      </Columns>

      <Section title="Broken links" note="Addresses people opened that don’t exist on the site.">
        <DataTable
          caption="Broken links"
          rows={view.broken}
          rowKey={(link) => link.path}
          columns={[
            { header: 'Address', value: (link) => link.path },
            { header: 'Times opened', value: (link) => link.views },
            { header: 'Last opened', value: (link) => link.lastSeen, render: (link) => formatDate(link.lastSeen), wideOnly: true },
          ]}
          empty="Nobody hit a missing page in this date range."
          limit={5}
        />
      </Section>
    </div>
  );
}

// -------------------------------------------------------------
// Articles
// -------------------------------------------------------------

function GroupTable({ name, rows }: { name: string; rows: GroupRow[] }) {
  return (
    <DataTable
      caption={`Reads by ${name.toLowerCase()}`}
      rows={rows}
      rowKey={(row) => row.name}
      columns={[
        { header: name, value: (row) => row.name },
        { header: 'Articles', value: (row) => row.articles },
        { header: 'Reads', value: (row) => row.reads },
        { header: 'Comments', value: (row) => row.comments, wideOnly: true },
      ]}
      empty="No published articles yet."
      limit={8}
    />
  );
}

export function ArticlesSection({ data, content }: { data: VisitData; content: SiteContent }) {
  const view = useMemo(() => {
    const visits = visitsIn(data.visits, data.period);
    const previousVisits = getPreviousVisits(data);
    const period = clampPeriod(data.period, data.coveredFrom);
    const buckets = getBuckets(period);
    const posts = listOf(content.posts);
    const comments = listOf(content.comments);
    const rows = getArticleRows(posts, comments, visits, data.period);
    const totalReads = (list: typeof rows) => list.reduce((sum, row) => sum + row.reads, 0);
    return {
      rows,
      buckets,
      reads: totalReads(rows),
      readsBefore: previousVisits && totalReads(getArticleRows(posts, [], previousVisits, data.period)),
      readsByBucket: countByBucket(
        visits.flatMap((visit) => visit.events.filter((event) => event.type === 'blog_read').map((event) => event.timestamp)),
        buckets,
      ),
      searches: getSearches(visits),
      documents: getDocumentOpens(visits),
    };
  }, [data, content.posts, content.comments]);

  const { rows } = view;
  const published = countIn(listOf(content.posts).map(getPublishedAt), data.period);
  const missed = view.searches.filter((search) => search.results === 0);

  return (
    <div className="space-y-8">
      <LoadProblem what="articles" result={content.posts} />
      <LoadProblem what="comments" result={content.comments} />
      {content.posts.ok && (
        <>
          <Stats>
            <Stat label="Article reads" value={formatCount(view.reads)} change={getChange(view.reads, view.readsBefore)} />
            <Stat label="Articles read" value={formatCount(rows.filter((row) => row.reads > 0).length)} note={`Out of ${formatCount(rows.length)} published`} />
            <Stat label="Published in this range" value={formatCount(published)} />
          </Stats>

          <Section title="Reads over time">
            <TrendChart caption="Article reads over time" buckets={view.buckets} series={[{ name: 'Reads', values: view.readsByBucket }]} csvName="article-reads" />
          </Section>

          <Section
            title="Every article"
            note="A read is one article opened in one visit. “Finished” is the share of readers who reached the end after spending some time on it. Select a heading to sort."
          >
            <DataTable
              caption="Reads by article"
              rows={rows}
              rowKey={(row) => row.id}
              columns={[
                {
                  header: 'Article',
                  value: (row) => row.title,
                  render: (row) => (
                    <Link to={`/posts/${row.id}`} className={LINK} dir="auto">
                      {row.title}
                    </Link>
                  ),
                },
                { header: 'Author', value: (row) => row.author, wideOnly: true },
                { header: 'Reads', value: (row) => row.reads },
                { header: 'Finished', value: (row) => row.finishRate, render: (row) => formatShare(row.finishRate) },
                { header: 'Typical time', value: (row) => row.medianReadMs, render: (row) => formatDuration(row.medianReadMs), wideOnly: true },
                ...(content.comments.ok ? [{ header: 'Comments', value: (row: (typeof rows)[number]) => row.comments, wideOnly: true }] : []),
                { header: 'Published', value: (row) => row.publishedAt, render: (row) => formatDate(row.publishedAt), wideOnly: true },
              ]}
              empty="No published articles yet."
              csvName="articles"
            />
          </Section>

          <Columns>
            <Section title="By genre">
              <GroupTable name="Genre" rows={groupArticles(rows, 'genre')} />
            </Section>
            <Section title="By author">
              <GroupTable name="Author" rows={groupArticles(rows, 'author')} />
            </Section>
            <Section title="By language">
              <GroupTable name="Language" rows={groupArticles(rows, 'language')} />
            </Section>
            <Section title="Archive documents opened">
              <BarList rows={view.documents} empty="Recorded from new visits on, so nothing to show yet." />
            </Section>
          </Columns>
        </>
      )}

      <Section
        title="What people search for"
        note={
          missed.length > 0
            ? `${formatCount(missed.length)} search ${missed.length === 1 ? 'term' : 'terms'} found no article, which could be topics to write about.`
            : 'Searches typed on the browse page.'
        }
      >
        <DataTable
          caption="Searches"
          rows={view.searches}
          rowKey={(row) => row.term}
          columns={[
            { header: 'Search', value: (row) => row.term },
            { header: 'Times', value: (row) => row.searches },
            { header: 'Articles found', value: (row) => row.results, render: (row) => (row.results === null ? 'Unknown' : row.results === 0 ? 'None' : formatCount(row.results)) },
          ]}
          empty="No searches in this date range."
          csvName="searches"
        />
      </Section>
    </div>
  );
}

// -------------------------------------------------------------
// Editorial
// -------------------------------------------------------------

const STATUS_NAMES: Array<[string, string]> = [
  ['draft', 'Draft'],
  ['pending', 'Waiting for review'],
  ['under_review', 'Being reviewed'],
  ['changes_requested', 'Sent back for changes'],
  ['approved', 'Published'],
  ['rejected', 'Rejected'],
];

export function EditorialSection({ period, content, now }: { period: Period; content: SiteContent; now: number }) {
  const view = useMemo(() => {
    const posts = listOf(content.posts);
    const editorial = getEditorial(posts, period);
    const buckets = getBuckets(clampPeriod(period, earliest([...editorial.startedAt, ...editorial.publishedAt])), true);
    return { ...editorial, buckets };
  }, [content.posts, period]);

  if (!content.posts.ok) return <LoadProblem what="articles" result={content.posts} />;

  const oldest = view.waiting[0];

  return (
    <div className="space-y-8">
      <Stats>
        <Stat
          label="Waiting now"
          value={formatCount(view.waiting.length)}
          note={oldest?.waitingSince ? `Longest wait ${formatDuration(now - oldest.waitingSince)}` : undefined}
        />
        <Stat
          label="Published"
          value={formatCount(view.published)}
          change={period.previous && getChange(view.published, countIn(view.publishedAt, period.previous))}
        />
        <Stat label="Time to a decision" value={formatDuration(view.medianDecisionMs)} note="Median, from the last hand-in" />
        <Stat label="Sent back for changes" value={formatCount(view.sentBack)} />
        <Stat label="Rejected" value={formatCount(view.rejected)} />
      </Stats>

      <Section title="Articles started and published" note="Drafts that haven’t been handed in are left out.">
        <TrendChart
          columns
          caption="Articles started and published over time"
          buckets={view.buckets}
          series={[
            { name: 'Started', values: countByBucket(view.startedAt, view.buckets) },
            { name: 'Published', values: countByBucket(view.publishedAt, view.buckets) },
          ]}
          csvName="editorial"
        />
      </Section>

      <Section title="Waiting for an editor" note="Longest wait first.">
        <DataTable
          caption="Articles waiting for review"
          rows={view.waiting}
          rowKey={(row) => row.id}
          columns={[
            {
              header: 'Article',
              value: (row) => row.title,
              render: (row) => (
                <Link to={`/editor/review/${row.id}`} className={LINK} dir="auto">
                  {row.title}
                </Link>
              ),
            },
            { header: 'Author', value: (row) => row.author, wideOnly: true },
            { header: 'Editor', value: (row) => row.editor },
            {
              header: 'Waiting',
              value: (row) => (row.waitingSince === null ? null : now - row.waitingSince),
              render: (row) => formatDuration(row.waitingSince === null ? null : now - row.waitingSince),
            },
          ]}
          empty="Nothing is waiting."
          csvName="review-queue"
        />
      </Section>

      <Columns>
        <Section title="Editors" note="Decisions made in this date range. “Open” is what they have now.">
          <DataTable
            caption="Decisions by editor"
            rows={view.editors}
            rowKey={(row) => row.id}
            columns={[
              { header: 'Editor', value: (row) => row.name },
              { header: 'Open', value: (row) => row.open },
              { header: 'Published', value: (row) => row.approved },
              { header: 'Sent back', value: (row) => row.sentBack, wideOnly: true },
              { header: 'Rejected', value: (row) => row.rejected, wideOnly: true },
            ]}
            empty="No editor activity in this date range."
            csvName="editors"
          />
        </Section>
        <Section title="All articles by status" note="As of now, whatever the date range.">
          <BarList
            rows={STATUS_NAMES.map(([status, name]) => ({ name, count: view.byStatus.get(status) ?? 0 }))}
            of={content.posts.data.length}
            empty="No articles yet."
          />
        </Section>
      </Columns>
    </div>
  );
}

// -------------------------------------------------------------
// Community
// -------------------------------------------------------------

export function CommunitySection({
  period,
  content,
  messages,
}: {
  period: Period;
  content: SiteContent;
  messages: Loaded<ContactMessage[]>;
}) {
  const view = useMemo(() => {
    const users = listOf(content.users);
    const joined = getJoinDates(users);
    const commented = listOf(content.comments).map((comment) => toMillis(comment.createdAt));
    const buckets = getBuckets(clampPeriod(period, earliest([...joined, ...commented])), true);
    return {
      joined,
      commented,
      buckets,
      roles: getRoles(users),
      commenters: getCommenters(listOf(content.comments), period),
      photos: getPhotoCounts(listOf(content.photos)),
      uploaded: listOf(content.photos).map((photo) => toMillis(photo.createdAt)),
      writers: new Set(listOf(content.posts).filter((post) => post.status === 'approved').map((post) => post.authorId)).size,
    };
  }, [content, period]);

  const change = (times: Array<number | null>) =>
    period.previous && getChange(countIn(times, period), countIn(times, period.previous));
  const noJoinDate = view.joined.filter((time) => time === null).length;
  const messageTimes = listOf(messages).map((message) => toMillis(message.createdAt));

  return (
    <div className="space-y-8">
      <LoadProblem what="members" result={content.users} />
      <LoadProblem what="comments" result={content.comments} />
      <LoadProblem what="gallery photos" result={content.photos} />
      <LoadProblem what="contact messages" result={messages} />

      <Stats>
        {content.users.ok && (
          <>
            <Stat
              label="Members"
              value={formatCount(content.users.data.length)}
              note={noJoinDate > 0 ? `${formatCount(noJoinDate)} without a join date` : undefined}
            />
            <Stat label="New members" value={formatCount(countIn(view.joined, period))} change={change(view.joined)} />
          </>
        )}
        {content.posts.ok && <Stat label="Published writers" value={formatCount(view.writers)} note="All time" />}
        {content.comments.ok && (
          <Stat label="Comments" value={formatCount(countIn(view.commented, period))} change={change(view.commented)} />
        )}
        {content.photos.ok && (
          <Stat
            label="Photos uploaded"
            value={formatCount(countIn(view.uploaded, period))}
            change={change(view.uploaded)}
            note={`${formatCount(view.photos.pending)} waiting for approval`}
          />
        )}
        {messages.ok && (
          <Stat label="Contact messages" value={formatCount(countIn(messageTimes, period))} />
        )}
      </Stats>

      {(content.users.ok || content.comments.ok) && (
        <Section title="New members and comments">
          <TrendChart
            columns
            caption="New members and comments over time"
            buckets={view.buckets}
            series={[
              { name: 'New members', values: countByBucket(view.joined, view.buckets) },
              { name: 'Comments', values: countByBucket(view.commented, view.buckets) },
            ]}
            csvName="community"
          />
        </Section>
      )}

      <Columns>
        {content.comments.ok && (
          <Section title="Most active commenters">
            <DataTable
              caption="Comments by member"
              rows={view.commenters}
              rowKey={(row) => row.id}
              columns={[
                { header: 'Member', value: (row) => row.name },
                { header: 'Comments', value: (row) => row.count },
              ]}
              empty="No comments in this date range."
            />
          </Section>
        )}
        {content.users.ok && (
          <Section title="Members by role" note="As of now, whatever the date range.">
            <BarList
              rows={view.roles.map(({ name, count }) => ({ name: humanize(name), count }))}
              of={content.users.data.length}
              empty="No members yet."
            />
          </Section>
        )}
        {content.photos.ok && (
          <Section title="Gallery photos" note="As of now, whatever the date range.">
            <BarList
              rows={[
                { name: 'Approved', count: view.photos.approved },
                { name: 'Waiting for approval', count: view.photos.pending },
                { name: 'Rejected', count: view.photos.rejected },
              ]}
              of={content.photos.data.length}
              empty="No photos yet."
            />
          </Section>
        )}
      </Columns>
    </div>
  );
}

// -------------------------------------------------------------
// Freshman guide and packing lists
// -------------------------------------------------------------

const checklist = getDedupedPackingData();
const PACKING_ITEMS = packingCategories.flatMap(({ key, title }) =>
  checklist[key].map((label) => ({ id: buildItemId(key, label), label, category: title })),
);

export function GuideSection({
  data,
  content,
  lists,
}: {
  /** Null when the visits could not be loaded. */
  data: VisitData | null;
  content: SiteContent;
  lists: Loaded<PackingDoc[]>;
}) {
  const sections = useMemo(() => data && getGuideSections(visitsIn(data.visits, data.period)), [data]);
  const packing = useMemo(() => getPacking(listOf(lists), PACKING_ITEMS), [lists]);
  const names = new Map(listOf(content.users).map((user) => [user.uid, user.displayName]));

  return (
    <div className="space-y-8">
      {sections && (
        <Section title="Guide sections opened">
          <BarList
            rows={sections.map(({ name, count }) => ({ name: humanize(name), count }))}
            empty="Nobody opened a guide section in this date range."
            limit={12}
          />
        </Section>
      )}

      <LoadProblem what="packing lists" result={lists} />
      {lists.ok && (
        <Section title="Packing lists" note="All saved lists, whatever the date range. Only signed-in students can save one.">
          {packing.total === 0 ? (
            <Empty>No student has saved a packing list yet.</Empty>
          ) : (
            <Stats>
              <Stat label="Students with a list" value={formatCount(packing.total)} />
              <Stat label="Average packed" value={formatShare(packing.averageShare)} note={`Of ${PACKING_ITEMS.length} items`} />
            </Stats>
          )}
        </Section>
      )}
      {packing.total > 0 && (
        <Columns>
          <Section title="How far along students are">
            <BarList rows={packing.bands} of={packing.total} empty="No lists yet." />
          </Section>
          <Section title="Packing by student">
            <DataTable
              caption="Packing progress by student"
              rows={packing.students}
              rowKey={(student) => student.userId}
              columns={[
                { header: 'Student', value: (student) => names.get(student.userId) || 'Unknown member' },
                { header: 'Packed', value: (student) => student.packed },
                { header: 'Done', value: (student) => student.share, render: (student) => formatShare(student.share) },
                {
                  header: 'Last updated',
                  value: (student) => student.lastUpdated,
                  render: (student) => formatDate(student.lastUpdated),
                  wideOnly: true,
                },
              ]}
              empty="No lists yet."
              limit={6}
            />
          </Section>
        </Columns>
      )}
      {packing.total > 0 && (
        <Section title="Packing items" note="Sort by “Packed by” to see what students leave until last.">
          <DataTable
            caption="Packing items"
            rows={packing.items}
            rowKey={(item) => item.id}
            columns={[
              { header: 'Item', value: (item) => item.label },
              { header: 'Category', value: (item) => item.category, wideOnly: true },
              { header: 'Packed by', value: (item) => item.packedBy },
            ]}
            empty="No items."
            csvName="packing-items"
          />
        </Section>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// Activity
// -------------------------------------------------------------

const ACTIVITY_FILTERS = [
  { value: 'all', label: 'Everything' },
  { value: 'traffic', label: 'Page views' },
  { value: 'blog', label: 'Articles' },
  { value: 'guide', label: 'Guide' },
  { value: 'packing', label: 'Packing' },
  { value: 'engagement', label: 'Comments and documents' },
  { value: 'admin', label: 'Staff actions' },
] as const;

type ActivityFilter = (typeof ACTIVITY_FILTERS)[number]['value'];

export function describeEvent(event: AnalyticsEvent, titles: Map<string, string>): string {
  const detail = (key: string) => String(event.details[key] ?? '');
  switch (event.type) {
    case 'page_view': {
      const page = describePath(event.path);
      const article = titles.get(page.key.replace('/posts/', ''));
      return article ? `Opened “${article}”` : page.area === 'unknown' ? 'Hit a missing page' : `Viewed ${page.label}`;
    }
    case 'guide_section':
      return `Chose guide section “${humanize(detail('section'))}”`;
    case 'blog_read':
      return `Started reading “${detail('postTitle')}”`;
    case 'blog_complete':
      return `Finished reading “${detail('postTitle')}”`;
    case 'blog_search':
      return `Searched for “${detail('searchTerm')}”`;
    case 'blog_filter':
      return `Filtered articles by ${detail('genre')}`;
    case 'document_open':
      return `Opened document “${detail('document')}”`;
    case 'packing_save':
      return 'Updated their packing list';
    default:
      return event.title || humanize(event.type);
  }
}

export function getPersonName(userId: string | null, names: Map<string, string>): string {
  return userId ? names.get(userId) || 'Unknown member' : 'Guest';
}

export function ActivitySection({
  data,
  allVisits,
  content,
}: {
  data: VisitData;
  /** Includes staff, so their actions can be listed even when their visits are left out. */
  allVisits: Visit[];
  content: SiteContent;
}) {
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    const titles = new Map(listOf(content.posts).map((post) => [post.id ?? '', post.title]));
    const names = new Map(listOf(content.users).map((user) => [user.uid, user.displayName || user.email]));
    return visitsIn(filter === 'admin' ? allVisits : data.visits, data.period)
      .flatMap((visit) =>
        visit.events
          .filter((event) => filter === 'all' || event.category === filter)
          .map((event) => ({
            id: event.id ?? `${event.sessionId}-${event.timestamp}`,
            time: event.timestamp,
            what: describeEvent(event, titles),
            who: getPersonName(visit.userId, names),
            path: event.path,
            device: `${event.device === 'mobile' ? 'Phone or tablet' : 'Computer'}, ${event.browser}`,
          })),
      )
      .sort((a, b) => b.time - a.time);
  }, [allVisits, content, data, filter]);

  const term = search.trim().toLowerCase();
  const matches = term
    ? rows.filter((row) => `${row.what} ${row.who} ${row.path}`.toLowerCase().includes(term))
    : rows;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Choices label="Kind of activity" options={[...ACTIVITY_FILTERS]} value={filter} onChange={setFilter} />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search activity"
          placeholder="Search by person, page or article"
          className="w-full rounded-lg border border-[#B3CFE5]/30 bg-transparent px-3 py-2 text-sm text-white placeholder:text-[#B3CFE5]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B3CFE5] sm:w-72"
        />
      </div>
      <DataTable
        key={`${filter} ${term}`}
        caption="Activity"
        rows={matches}
        rowKey={(row) => row.id}
        columns={[
          { header: 'What', value: (row) => row.what },
          { header: 'Who', value: (row) => row.who },
          { header: 'Address', value: (row) => row.path, render: (row) => <span className="[overflow-wrap:anywhere]">{row.path}</span>, wideOnly: true },
          { header: 'Device', value: (row) => row.device, wideOnly: true },
          { header: 'When', value: (row) => row.time, render: (row) => formatDateTime(row.time) },
        ]}
        empty="No activity matches."
        limit={50}
        csvName="activity"
      />
    </div>
  );
}

// -------------------------------------------------------------
// Audit log
// -------------------------------------------------------------

export function AuditSection({
  period,
  content,
  entries,
}: {
  period: Period;
  content: SiteContent;
  entries: Loaded<AdminAuditEntry[]>;
}) {
  if (!entries.ok) return <LoadProblem what="the audit log" result={entries} />;

  const titles = new Map(listOf(content.posts).map((post) => [post.id ?? '', post.title]));
  const names = new Map(listOf(content.users).map((user) => [user.uid, user.displayName || user.email]));
  const describeTarget = ({ targetId = '', targetType = '' }: AdminAuditEntry) =>
    titles.get(targetId) || names.get(targetId) || [humanize(targetType), targetId].filter(Boolean).join(' ');
  const describeDetails = ({ details = {} }: AdminAuditEntry) =>
    Object.entries(details)
      .map(([key, value]) => `${humanize(key.replace(/([A-Z])/g, ' $1').toLowerCase())}: ${String(value)}`)
      .join(', ');

  return (
    <Section
      title="Changes made by admins"
      note="The newest 300. Changes by editors and moderators may only show under Activity, Staff actions."
    >
      <DataTable
        caption="Audit log"
        rows={entries.data.filter((entry) => entry.timestamp >= period.start && entry.timestamp <= period.end)}
        rowKey={(entry) => entry.id ?? String(entry.timestamp)}
        columns={[
          { header: 'Change', value: (entry) => entry.action },
          { header: 'On', value: describeTarget, render: (entry) => <span className="[overflow-wrap:anywhere]">{describeTarget(entry)}</span>, wideOnly: true },
          { header: 'By', value: (entry) => entry.performedBy },
          { header: 'Details', value: describeDetails, wideOnly: true },
          { header: 'When', value: (entry) => entry.timestamp, render: (entry) => formatDateTime(entry.timestamp) },
        ]}
        empty="No changes in this date range."
        limit={25}
        csvName="audit-log"
      />
    </Section>
  );
}
