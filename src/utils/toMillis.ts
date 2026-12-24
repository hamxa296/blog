/** Reads the date formats found in this database: Firestore timestamps, ISO strings and numbers. */
export function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const seconds = (value as { seconds?: unknown }).seconds;
  return typeof seconds === 'number' ? seconds * 1000 : null;
}
