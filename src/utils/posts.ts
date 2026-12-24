import { sanitizeUrl } from './sanitize';

/** Shown on articles that have no header image of their own. */
export const DEFAULT_HEADER_IMAGE = '/background.webp';

/** Genres an author can choose. The browse page filters by the same list. */
export const POST_GENRES = [
  'General',
  'Academic',
  'Cultural',
  'Sports',
  'Campus Life',
  'Freshman Tips',
  'Societies',
  'Culture',
  'Profiles',
  'Events',
  'Guides',
  'Photo Story',
] as const;

interface TimestampLike {
  seconds?: number;
}

interface DatedPost {
  createdAt?: TimestampLike | null;
  publishedAt?: TimestampLike | null;
}

/** When readers first saw the article. Older articles have no `publishedAt`. */
export function publishedDate<T extends DatedPost>(post: T): T['createdAt'] | T['publishedAt'] {
  return post.publishedAt ?? post.createdAt;
}

export function sortByPublished<T extends DatedPost>(posts: T[]): T[] {
  return [...posts].sort(
    (a, b) => (publishedDate(b)?.seconds ?? 0) - (publishedDate(a)?.seconds ?? 0),
  );
}

/** Genres that have at least one article: the standard ones first, then any older ones. */
export function genresInUse(posts: { genre?: string }[]): string[] {
  const used = new Map<string, string>();
  for (const { genre } of posts) {
    const name = genre?.trim();
    if (name && !used.has(name.toLowerCase())) used.set(name.toLowerCase(), name);
  }
  const standard = POST_GENRES.filter((genre) => used.delete(genre.toLowerCase()));
  return [...standard, ...[...used.values()].sort((a, b) => a.localeCompare(b))];
}

export function isValidHeaderImage(value: string): boolean {
  const url = value.trim();
  if (!url) return true;
  return /^(https?:\/\/|\/)/i.test(url) && sanitizeUrl(url) !== '';
}
