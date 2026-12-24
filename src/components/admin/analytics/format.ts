export const NOT_AVAILABLE = 'n/a';

export const formatCount = (value: number) => value.toLocaleString('en-GB');

export const formatShare = (share: number | null) =>
  share === null ? NOT_AVAILABLE : `${Math.round(share * 100)}%`;

export const formatDate = (time: number | null) =>
  time === null
    ? 'Unknown'
    : new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const formatDateTime = (time: number) =>
  new Date(time).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Rounds a length of time to its largest useful unit, such as "4 min" or "2.5 days". */
export function formatDuration(ms: number | null): string {
  if (ms === null) return NOT_AVAILABLE;
  const seconds = ms / 1000;
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  const minutes = seconds / 60;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours * 10) / 10} hr`;
  const days = hours < 240 ? Math.round((hours / 24) * 10) / 10 : Math.round(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Turns an ID such as "what-to-pack" into "What to pack". */
export function humanize(id: string): string {
  const text = id.replace(/[-_]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
