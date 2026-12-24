import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  loadAuditLog,
  loadContactMessages,
  loadEvents,
  loadPackingLists,
  loadSiteContent,
} from '../../../services/analyticsData';
import { buildVisits, getPeriod, getStaffIds, type RangeKey } from '../../../utils/analyticsMetrics';
import {
  ActivitySection,
  ArticlesSection,
  AuditSection,
  CommunitySection,
  EditorialSection,
  GuideSection,
  TrafficSection,
  type VisitData,
} from './sections';
import { formatCount, formatDate } from './format';
import { Choices, Empty, LoadProblem, TEXT_BUTTON } from './ui';
import { useSource } from './useSource';

const RANGES: Array<{ value: RangeKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: 'all', label: 'All time' },
];

const SECTIONS = [
  { id: 'traffic', label: 'Traffic', usesVisits: true, showsChanges: true },
  { id: 'articles', label: 'Articles', usesVisits: true, showsChanges: true },
  { id: 'editorial', label: 'Editorial', usesVisits: false, showsChanges: true },
  { id: 'community', label: 'Community', usesVisits: false, showsChanges: true },
  { id: 'guide', label: 'Guide and packing', usesVisits: true, showsChanges: false },
  { id: 'activity', label: 'Activity', usesVisits: true, showsChanges: false },
  { id: 'audit', label: 'Audit log', usesVisits: false, showsChanges: false },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

const EVENTS_PER_LOAD = 5000;

/**
 * Loads a source only once its section is open, to save database reads. Give each
 * use its own key, so one section never receives another's result.
 */
function WithSource<T>({
  load,
  refreshKey,
  children,
}: {
  load: (fresh: boolean) => Promise<T>;
  refreshKey: number;
  children: (result: T) => ReactNode;
}) {
  const { result } = useSource(load, refreshKey);
  return result === null ? <Empty>Loading…</Empty> : children(result);
}

export default function AnalyticsDashboard({ refreshKey }: { refreshKey: number }) {
  const [section, setSection] = useState<SectionId>('traffic');
  const [range, setRange] = useState<RangeKey>('30d');
  const [includeStaff, setIncludeStaff] = useState(false);
  const [maxEvents, setMaxEvents] = useState(EVENTS_PER_LOAD);

  const load = useCallback(
    async (fresh: boolean) => {
      const since = getPeriod(range, Date.now()).previous?.start ?? 0;
      const [events, content] = await Promise.all([
        loadEvents(since, maxEvents, fresh),
        loadSiteContent(fresh),
      ]);
      const now = Date.now();
      return { events, content, now, period: getPeriod(range, now) };
    },
    [range, maxEvents],
  );
  const { result, loading } = useSource(load, refreshKey);

  const visits = useMemo(() => {
    if (!result?.events.ok) return null;
    const { events } = result.events.data;
    const staffIds = result.content.users.ok ? getStaffIds(result.content.users.data) : new Set<string>();
    const all = buildVisits(events, staffIds);
    const data: VisitData = {
      visits: includeStaff ? all : all.filter((visit) => !visit.isStaff),
      coveredFrom: events.length ? events[events.length - 1].timestamp : null,
      period: result.period,
    };
    return { all, data };
  }, [result, includeStaff]);

  const current = SECTIONS.find(({ id }) => id === section) ?? SECTIONS[0];

  const renderSection = () => {
    if (!result) return <Empty>Loading…</Empty>;
    const { content, period, now } = result;
    switch (section) {
      case 'traffic':
        return visits && <TrafficSection data={visits.data} content={content} />;
      case 'articles':
        return visits && <ArticlesSection data={visits.data} content={content} />;
      case 'activity':
        return visits && <ActivitySection data={visits.data} allVisits={visits.all} content={content} />;
      case 'editorial':
        return <EditorialSection period={period} content={content} now={now} />;
      case 'community':
        return (
          <WithSource key={section} load={loadContactMessages} refreshKey={refreshKey}>
            {(messages) => <CommunitySection period={period} content={content} messages={messages} />}
          </WithSource>
        );
      case 'guide':
        return (
          <WithSource key={section} load={loadPackingLists} refreshKey={refreshKey}>
            {(lists) => <GuideSection data={visits?.data ?? null} content={content} lists={lists} />}
          </WithSource>
        );
      case 'audit':
        return (
          <WithSource key={section} load={loadAuditLog} refreshKey={refreshKey}>
            {(entries) => <AuditSection period={period} content={content} entries={entries} />}
          </WithSource>
        );
    }
  };

  const eventWindow = result?.events.ok ? result.events.data : null;
  const oldestLoaded = eventWindow?.events[eventWindow.events.length - 1]?.timestamp ?? null;
  const isCutShort =
    result !== null && eventWindow !== null && !eventWindow.complete && oldestLoaded !== null && oldestLoaded > result.period.start;

  return (
    <div>
      <h2 className="text-2xl font-bold text-white">Analytics</h2>

      <nav aria-label="Analytics sections" className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-b border-[#B3CFE5]/20">
        {SECTIONS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-current={id === section ? 'page' : undefined}
            onClick={() => setSection(id)}
            className={`-mb-px cursor-pointer whitespace-nowrap border-b-2 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B3CFE5] ${
              id === section ? 'border-white text-white' : 'border-transparent text-[#B3CFE5]/80 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="mb-8 mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Choices label="Date range" options={RANGES} value={range} onChange={setRange} />
        {current.usesVisits && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[#d9e6f2]">
            <input
              type="checkbox"
              checked={includeStaff}
              onChange={(event) => setIncludeStaff(event.target.checked)}
              className="h-4 w-4 accent-[#338ced]"
            />
            Include staff visits
          </label>
        )}
        {range !== 'all' && current.showsChanges && (
          <span className="text-sm text-[#B3CFE5]/80">
            Changes are against {range === 'today' ? 'yesterday' : `the ${parseInt(range)} days before`}, up to the same time.
          </span>
        )}
        {loading && result && (
          <span role="status" className="text-sm text-[#B3CFE5]/80">
            Updating…
          </span>
        )}
      </div>

      <div className={`space-y-8 transition-opacity ${loading && result ? 'opacity-60' : ''}`}>
        {result && current.usesVisits && <LoadProblem what="visits" result={result.events} />}
        {current.usesVisits && isCutShort && eventWindow && (
          <p className="text-sm text-[#d9e6f2]">
            Showing the newest {formatCount(eventWindow.events.length)} actions, back to {formatDate(oldestLoaded)}.{' '}
            <button type="button" className={TEXT_BUTTON} onClick={() => setMaxEvents(maxEvents + EVENTS_PER_LOAD)}>
              Load older
            </button>
          </p>
        )}
        {renderSection()}
      </div>
    </div>
  );
}
