import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { HOURS_PER_SLOT, WEEKDAYS, type Bucket } from '../../../utils/analyticsMetrics';
import { formatCount } from './format';
import { DataTable, Empty, TEXT_BUTTON } from './ui';

// Checked for contrast and color blindness against the CMS panel (#0A1931).
export const SERIES_COLORS = ['#338ced', '#e76624'];
const SURFACE = '#0f2440';

export interface Series {
  name: string;
  values: number[];
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Whole-number axis steps of 1, 2 or 5 times a power of ten. */
function getTicks(max: number): number[] {
  const rough = Math.max(max, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? 1);
  const ticks = [0];
  while (ticks[ticks.length - 1] < max || ticks.length < 2) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

const HEIGHT = 240;
const MARGIN = { top: 12, right: 12, bottom: 32, left: 48 };

/**
 * Counts over time, for one or two series that share an axis. Use `columns` for
 * things that happen rarely, where a line would only zigzag between 0 and 1.
 */
export function TrendChart({
  caption,
  buckets,
  series,
  csvName,
  columns = false,
}: {
  caption: string;
  buckets: Bucket[];
  series: Series[];
  columns?: boolean;
  csvName: string;
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const total = series.reduce((sum, { values }) => sum + values.reduce((a, b) => a + b, 0), 0);
  if (buckets.length === 0 || total === 0) return <Empty>Nothing in this date range.</Empty>;

  const last = buckets.length - 1;
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const ticks = getTicks(Math.max(...series.flatMap(({ values }) => values)));
  const top = ticks[ticks.length - 1];
  const band = plotWidth / buckets.length;
  const x = (index: number) =>
    MARGIN.left +
    (columns ? (index + 0.5) * band : last === 0 ? plotWidth / 2 : (index / last) * plotWidth);
  const y = (value: number) => MARGIN.top + plotHeight * (1 - value / top);

  const labelEvery = Math.max(1, Math.ceil(buckets.length / Math.max(2, Math.floor(plotWidth / 90))));
  const activeBucket = active === null ? null : buckets[active];

  const moveTo = (event: PointerEvent<SVGSVGElement>) => {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left;
    const share = position / Math.max(1, plotWidth);
    const index = columns ? Math.floor(share * buckets.length) : Math.round(share * last);
    setActive(Math.min(last, Math.max(0, index)));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    setActive((index) => Math.min(last, Math.max(0, (index ?? 0) + step)));
  };

  return (
    <figure>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#d9e6f2]">
          {series.length > 1 &&
            series.map(({ name }, index) => (
              <li key={name} className="flex items-center gap-2">
                <span
                  className={columns ? 'h-3 w-3 rounded-sm' : 'h-0.5 w-4 rounded'}
                  style={{ background: SERIES_COLORS[index] }}
                />
                {name}
              </li>
            ))}
        </ul>
        <button type="button" className={TEXT_BUTTON} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show as chart' : 'Show as table'}
        </button>
      </div>

      {asTable ? (
        <DataTable
          caption={caption}
          rows={buckets.map((bucket, index) => ({ bucket, index }))}
          rowKey={({ bucket }) => String(bucket.start)}
          columns={[
            { header: 'When', value: ({ bucket }) => bucket.title },
            ...series.map(({ name, values }) => ({
              header: name,
              value: ({ index }: { index: number }) => values[index],
            })),
          ]}
          empty="Nothing in this date range."
          limit={31}
          csvName={csvName}
        />
      ) : (
        <div ref={ref} className="relative">
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${caption}. Use the left and right arrow keys to read each point.`}
            tabIndex={0}
            className="block touch-pan-y rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B3CFE5]"
            onPointerMove={moveTo}
            onPointerDown={moveTo}
            onPointerLeave={() => setActive(null)}
            onKeyDown={onKeyDown}
            onFocus={() => setActive((index) => index ?? last)}
            onBlur={() => setActive(null)}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="#B3CFE5"
                  strokeOpacity={tick === 0 ? 0.4 : 0.14}
                />
                <text x={MARGIN.left - 10} y={y(tick) + 5} textAnchor="end" fontSize={14} fill="#B3CFE5" fillOpacity={0.8} className="tabular-nums">
                  {formatCount(tick)}
                </text>
              </g>
            ))}
            {buckets.map((bucket, index) =>
              (last - index) % labelEvery === 0 ? (
                <text
                  key={bucket.start}
                  x={x(index)}
                  y={HEIGHT - 8}
                  textAnchor={columns || last === 0 ? 'middle' : index === last ? 'end' : index === 0 ? 'start' : 'middle'}
                  fontSize={14}
                  fill="#B3CFE5"
                  fillOpacity={0.8}
                >
                  {bucket.label}
                </text>
              ) : null,
            )}
            {active !== null && columns && (
              <rect x={x(active) - band / 2} y={MARGIN.top} width={band} height={plotHeight} fill="#B3CFE5" fillOpacity={0.1} />
            )}
            {active !== null && !columns && (
              <line x1={x(active)} x2={x(active)} y1={MARGIN.top} y2={y(0)} stroke="#B3CFE5" strokeOpacity={0.6} />
            )}
            {columns &&
              series.map(({ name, values }, index) =>
                values.map((value, i) => {
                  const barWidth = Math.max(2, Math.min(24, (band * 0.7) / series.length - 2));
                  const left = x(i) + (index - series.length / 2) * (barWidth + 2) + 1;
                  const radius = Math.min(4, barWidth / 2);
                  return value > 0 ? (
                    <path
                      key={`${name} ${buckets[i].start}`}
                      d={`M${left},${y(0)} V${y(value) + radius} q0,${-radius} ${radius},${-radius} h${barWidth - 2 * radius} q${radius},0 ${radius},${radius} V${y(0)} Z`}
                      fill={SERIES_COLORS[index]}
                    />
                  ) : null;
                }),
              )}
            {!columns && series.map(({ name, values }, index) => {
              const points = values.map((value, i) => `${x(i)},${y(value)}`).join(' ');
              return (
                <g key={name}>
                  {series.length === 1 && values.length > 1 && (
                    <polygon
                      points={`${x(0)},${y(0)} ${points} ${x(values.length - 1)},${y(0)}`}
                      fill={SERIES_COLORS[index]}
                      fillOpacity={0.12}
                    />
                  )}
                  <polyline
                    points={points}
                    fill="none"
                    stroke={SERIES_COLORS[index]}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {(active !== null || values.length === 1) && (
                    <circle
                      cx={x(active ?? 0)}
                      cy={y(values[active ?? 0])}
                      r={5}
                      fill={SERIES_COLORS[index]}
                      stroke={SURFACE}
                      strokeWidth={2}
                    />
                  )}
                </g>
              );
            })}
          </svg>
          {active !== null && activeBucket && (
            <div
              role="status"
              className="pointer-events-none absolute top-2 z-10 w-max max-w-[220px] rounded-lg border border-[#B3CFE5]/30 bg-[#0A1931] px-3 py-2 text-sm shadow-lg shadow-[#040c1a]/60"
              style={
                x(active) > width / 2 ? { right: width - x(active) + 12 } : { left: x(active) + 12 }
              }
            >
              <div className="text-[#B3CFE5]">{activeBucket.title}</div>
              {series.map(({ name, values }, index) => (
                <div key={name} className="mt-1 flex items-center gap-2">
                  <span className="h-0.5 w-3 rounded" style={{ background: SERIES_COLORS[index] }} />
                  <span className="font-semibold text-white">{formatCount(values[active])}</span>
                  <span className="text-[#B3CFE5]">{name.toLowerCase()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

/** Ranked bars. Every bar carries its number, so there is nothing to hover for. */
export function BarList({
  rows,
  of,
  empty,
  limit = 8,
}: {
  rows: Array<{ name: string; count: number }>;
  /** The whole that each bar is a share of. Leave out when the rows don't add up to one. */
  of?: number;
  empty: string;
  limit?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  if (rows.length === 0 || rows.every((row) => row.count === 0)) return <Empty>{empty}</Empty>;
  const longest = Math.max(...rows.map((row) => row.count));
  const visible = showAll ? rows : rows.slice(0, limit);

  return (
    <div>
      <ul className="space-y-3">
        {visible.map((row) => (
          <li key={row.name}>
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="min-w-0 text-white [overflow-wrap:anywhere]">{row.name}</span>
              <span className="whitespace-nowrap tabular-nums text-[#d9e6f2]">
                {formatCount(row.count)}
                {of ? ` (${Math.round((row.count / of) * 100)}%)` : ''}
              </span>
            </div>
            <div
              className="mt-1.5 h-2 rounded-r"
              style={{
                width: `${(row.count / longest) * 100}%`,
                minWidth: row.count > 0 ? 3 : 0,
                background: SERIES_COLORS[0],
              }}
            />
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <button type="button" className={`mt-4 ${TEXT_BUTTON}`} onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${formatCount(rows.length)}`}
        </button>
      )}
    </div>
  );
}

// One hue from near the panel color up to bright, with the ink that reads on each step.
const HEAT_STEPS = [
  { background: '#0e3d7e', color: '#ffffff' },
  { background: '#1757ac', color: '#ffffff' },
  { background: '#2370cd', color: '#ffffff' },
  { background: '#6aabf1', color: '#0A1931' },
  { background: '#b6d5f8', color: '#0A1931' },
];

/** Page views by weekday and time of day. It is a table, so the numbers are always there to read. */
export function BusyTimes({ grid }: { grid: number[][] }) {
  const max = Math.max(...grid.flat());
  if (max === 0) return <Empty>Nothing in this date range.</Empty>;
  const slots = grid[0].map((_, index) => index * HOURS_PER_SLOT);
  const hour = (value: number) => String(value % 24).padStart(2, '0');

  return (
    <table className="w-full table-fixed border-separate border-spacing-0.5 text-center text-sm tabular-nums">
      <caption className="sr-only">Page views by weekday and time of day</caption>
      <thead>
        <tr className="text-[#B3CFE5]/80">
          <td className="w-10" />
          {slots.map((slot) => (
            <th key={slot} scope="col" className="pb-1 text-left font-normal" aria-label={`${hour(slot)}:00 to ${hour(slot + HOURS_PER_SLOT)}:00`}>
              {hour(slot)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.map((row, day) => (
          <tr key={WEEKDAYS[day]}>
            <th scope="row" className="text-left font-normal text-[#B3CFE5]/80">
              {WEEKDAYS[day]}
            </th>
            {row.map((count, slot) => (
              <td
                key={slot}
                className="h-9 rounded text-[#B3CFE5]/60"
                style={count > 0 ? HEAT_STEPS[Math.min(4, Math.floor((count / max) * 5))] : { background: 'rgba(179,207,229,0.05)' }}
              >
                {count}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
