export type PageArea = 'public' | 'staff' | 'unknown';

export interface PageInfo {
  /** Path without query string, used to group views of the same page. */
  key: string;
  label: string;
  area: PageArea;
}

const PUBLIC_PAGES: Record<string, string> = {
  '/': 'Home',
  '/guide': 'Freshman guide',
  '/browse': 'Browse articles',
  '/map': 'Campus map',
  '/gallery': 'Gallery',
  '/archives': 'Archives',
  '/about': 'About',
  '/contact': 'Contact',
  '/login': 'Log in',
  '/signup': 'Sign up',
  '/profile': 'Profile',
  '/write': 'Write an article',
};

const STAFF_PAGES: Record<string, string> = {
  '/cms': 'Admin CMS',
  '/admin': 'Admin CMS',
  '/editor': 'Editor workspace',
  '/editor/login': 'Editor log in',
};

/** Names a page and says who it is for. Paths no route matches come back as 'unknown'. */
export function describePath(path: string): PageInfo {
  const key = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (PUBLIC_PAGES[key]) return { key, label: PUBLIC_PAGES[key], area: 'public' };
  if (STAFF_PAGES[key]) return { key, label: STAFF_PAGES[key], area: 'staff' };
  if (/^\/posts\/[^/]+$/.test(key)) return { key, label: 'Article', area: 'public' };
  if (/^\/editor\/review\/[^/]+$/.test(key)) return { key, label: 'Article review', area: 'staff' };
  return { key, label: 'Page not found', area: 'unknown' };
}
