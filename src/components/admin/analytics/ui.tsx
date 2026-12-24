import { useState, type ReactNode } from 'react';
import type { Loaded } from '../../../services/analyticsData';
import { downloadCsv } from '../../../utils/downloadCsv';
import { formatCount } from './format';

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B3CFE5]';

export const TEXT_BUTTON = `whitespace-nowrap rounded text-sm font-medium text-[#B3CFE5] underline decoration-[#B3CFE5]/40 underline-offset-4 transition-colors hover:text-white hover:decoration-white cursor-pointer ${FOCUS_RING}`;

export function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 border-t border-[#B3CFE5]/15 pt-6">
      <div className="mb-4">
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        {note && <p className="mt-1 max-w-prose text-sm text-[#B3CFE5]/75">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** Two sections beside each other on wide screens. */
export function Columns({ children }: { children: ReactNode }) {
  return <div className="grid gap-x-10 gap-y-8 xl:grid-cols-2">{children}</div>;
}

// -------------------------------------------------------------
// Headline numbers
// -------------------------------------------------------------

export function Stats({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">{children}</dl>;
}

export function Stat({
  label,
  value,
  change,
  note,
}: {
  label: string;
  value: string;
  change?: Change | null;
  note?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-[#B3CFE5]/75">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold text-white">{value}</dd>
      {change && (
        <dd className={`mt-1 text-sm font-medium ${change.direction === 'down' ? 'text-[#f1a27c]' : change.direction === 'up' ? 'text-[#6fd07a]' : 'text-[#B3CFE5]/75'}`}>
          {change.text}
        </dd>
      )}
      {note && <dd className="mt-1 text-sm text-[#B3CFE5]/75">{note}</dd>}
    </div>
  );
}

export interface Change {
  direction: 'up' | 'down' | 'same';
  text: string;
}

/** Compares a count with the period before, in words as well as color. */
export function getChange(current: number, previous: number | null): Change | null {
  if (previous === null) return null;
  if (current === previous) return { direction: 'same', text: 'Same as before' };
  const direction = current > previous ? 'up' : 'down';
  if (previous === 0) return { direction, text: 'Up from 0' };
  const percent = Math.round((Math.abs(current - previous) / previous) * 100);
  // A percentage of a handful is noise, so small counts show the earlier number instead.
  return {
    direction,
    text:
      previous < 10
        ? `${direction === 'up' ? 'Up' : 'Down'} from ${previous}`
        : `${direction === 'up' ? 'Up' : 'Down'} ${percent}%`,
  };
}

// -------------------------------------------------------------
// Missing data
// -------------------------------------------------------------

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-sm text-[#B3CFE5]/75">{children}</p>;
}

/** Says which numbers are missing and why, so a refused read never looks like a zero. */
export function LoadProblem({ what, result }: { what: string; result: Loaded<unknown> }) {
  if (result.ok) return null;
  return (
    <p role="alert" className="rounded-lg border border-[#d28e05]/60 bg-[#d28e05]/10 px-4 py-3 text-sm text-white">
      <strong className="font-semibold">Could not load {what}.</strong>{' '}
      {result.denied
        ? 'The database rules don’t allow this account to read that.'
        : 'Check your connection, then press Refresh.'}
    </p>
  );
}

// -------------------------------------------------------------
// Tables
// -------------------------------------------------------------

export interface Column<T> {
  header: string;
  /** What the column sorts by, and what goes in the CSV file. */
  value: (row: T) => string | number | null;
  /** What the cell shows, when it isn't simply the value. */
  render?: (row: T) => ReactNode;
  /** Drops the column on phones. The CSV file still has it. */
  wideOnly?: boolean;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
  limit = 10,
  csvName,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: string;
  limit?: number;
  csvName?: string;
}) {
  const [sort, setSort] = useState<{ index: number; ascending: boolean } | null>(null);
  const [count, setCount] = useState(limit);

  if (rows.length === 0) return <Empty>{empty}</Empty>;

  const isNumeric = columns.map((column) => rows.some((row) => typeof column.value(row) === 'number'));
  const sorted = [...rows];
  if (sort) {
    const { value } = columns[sort.index];
    sorted.sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      const order =
        typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.ascending ? order : -order;
    });
  }
  // Long lists open in steps, so thousands of rows never render at once.
  const nextCount = rows.length <= 200 ? rows.length : count + 200;

  const toggleSort = (index: number) =>
    setSort((current) =>
      current?.index === index
        ? { index, ascending: !current.ascending }
        : { index, ascending: !isNumeric[index] },
    );

  const cellClass = (index: number) =>
    `py-2.5 pr-4 last:pr-0 align-top ${isNumeric[index] ? 'text-right tabular-nums whitespace-nowrap' : 'text-left'} ${columns[index].wideOnly ? 'hidden md:table-cell' : ''}`;

  return (
    <div>
      <table className="w-full border-collapse text-sm text-[#d9e6f2]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[#B3CFE5]/25">
            {columns.map((column, index) => (
              <th
                key={column.header}
                scope="col"
                aria-sort={sort?.index === index ? (sort.ascending ? 'ascending' : 'descending') : undefined}
                className={`font-medium ${cellClass(index)}`}
              >
                <button
                  type="button"
                  onClick={() => toggleSort(index)}
                  className={`cursor-pointer rounded text-[#B3CFE5]/75 hover:text-white ${isNumeric[index] ? 'text-right' : 'text-left'} ${FOCUS_RING}`}
                >
                  {column.header}
                  {sort?.index === index && <span aria-hidden="true">{sort.ascending ? ' ↑' : ' ↓'}</span>}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, count).map((row) => (
            <tr key={rowKey(row)} className="border-b border-[#B3CFE5]/10">
              {columns.map((column, index) => {
                const value = column.value(row);
                return (
                  <td key={column.header} className={`${cellClass(index)} ${index === 0 ? 'text-white [overflow-wrap:anywhere]' : ''}`}>
                    {column.render ? column.render(row) : typeof value === 'number' ? formatCount(value) : value}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {(rows.length > limit || csvName) && (
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {rows.length > limit && (
            <button
              type="button"
              className={TEXT_BUTTON}
              onClick={() => setCount(count >= rows.length ? limit : nextCount)}
            >
              {count >= rows.length
                ? 'Show fewer'
                : nextCount >= rows.length
                  ? `Show all ${formatCount(rows.length)}`
                  : `Show 200 more of ${formatCount(rows.length)}`}
            </button>
          )}
          {csvName && (
            <button
              type="button"
              className={TEXT_BUTTON}
              onClick={() =>
                downloadCsv(csvName, [
                  columns.map((column) => column.header),
                  ...sorted.map((row) => columns.map((column) => column.value(row))),
                ])
              }
            >
              Download CSV
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------
// Choices
// -------------------------------------------------------------

export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`cursor-pointer whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${FOCUS_RING} ${
            option.value === value
              ? 'border-[#B3CFE5] bg-[#4A7FA7] text-white'
              : 'border-[#B3CFE5]/25 text-[#B3CFE5] hover:border-[#B3CFE5]/60 hover:text-white'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
