/**
 * Reads published articles for the functions in `api/`, through Firestore's REST API and without
 * signing in. The database rules therefore treat these reads like those of any visitor.
 */
import { SITE_URL } from '../src/utils/site.js';

const TIMEOUT_MS = 4000;

/** Firestore's REST API wraps every value in an object that names its type. */
interface FirestoreDocument {
  name: string;
  fields?: Record<string, { stringValue?: string; timestampValue?: string }>;
}

export interface ArticleSummary {
  title: string;
  description: string;
  photoUrl: string;
  authorName: string;
}

export interface ArticleEntry {
  id: string;
  /** ISO date of the last change, when known. */
  changedAt?: string;
}

async function callFirestore(path: string, query: URLSearchParams, body?: unknown) {
  const project = process.env.VITE_FIREBASE_PROJECT_ID;
  const apiKey = process.env.VITE_FIREBASE_API_KEY;
  if (!project || !apiKey) throw new Error('The Firebase settings are missing.');

  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const origin = host ? `http://${host}` : 'https://firestore.googleapis.com';
  query.set('key', apiKey);
  return fetch(`${origin}/v1/projects/${project}/databases/(default)/documents${path}?${query}`, {
    method: body ? 'POST' : 'GET',
    // The key may be limited to requests that come from the site.
    headers: { 'Content-Type': 'application/json', Referer: `${SITE_URL}/` },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** The article, or null when it doesn't exist or isn't published. */
export async function fetchPublishedArticle(id: string): Promise<ArticleSummary | null> {
  const query = new URLSearchParams();
  for (const field of ['title', 'description', 'photoUrl', 'authorName', 'status']) {
    query.append('mask.fieldPaths', field);
  }
  const response = await callFirestore(`/posts/${encodeURIComponent(id)}`, query);
  // The rules also refuse reads of articles that don't exist or aren't published.
  if (response.status === 404 || response.status === 403) return null;
  if (!response.ok) throw new Error(`Firestore answered ${response.status}.`);

  const { fields = {} } = (await response.json()) as FirestoreDocument;
  const text = (name: string) => fields[name]?.stringValue?.trim() ?? '';
  if (text('status') !== 'approved' || !text('title')) return null;
  return {
    title: text('title'),
    description: text('description'),
    photoUrl: text('photoUrl'),
    authorName: text('authorName'),
  };
}

export async function fetchPublishedArticles(): Promise<ArticleEntry[]> {
  const response = await callFirestore(':runQuery', new URLSearchParams(), {
    structuredQuery: {
      from: [{ collectionId: 'posts' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'approved' },
        },
      },
      select: {
        fields: ['createdAt', 'publishedAt', 'updatedAt'].map((fieldPath) => ({ fieldPath })),
      },
    },
  });
  if (!response.ok) throw new Error(`Firestore answered ${response.status}.`);

  const rows = (await response.json()) as { document?: FirestoreDocument }[];
  return rows
    .flatMap(({ document }) => (document ? [document] : []))
    .map(({ name, fields = {} }) => ({
      id: name.slice(name.lastIndexOf('/') + 1),
      changedAt:
        fields.updatedAt?.timestampValue ??
        fields.publishedAt?.timestampValue ??
        fields.createdAt?.timestampValue,
    }))
    .sort((a, b) => (b.changedAt ?? '').localeCompare(a.changedAt ?? ''));
}
