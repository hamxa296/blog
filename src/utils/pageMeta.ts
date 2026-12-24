export const SITE_NAME = 'GIKI Chronicles';
export const SITE_URL = 'https://gikichronicles.com';

export interface PageMeta {
  title: string;
  description: string;
}

export const DEFAULT_META: PageMeta = {
  title: SITE_NAME,
  description:
    'GIKI Chronicles — student stories, campus gallery, freshman guide, and more from the GIKI valley.',
};

const PAGES: Record<string, Partial<PageMeta>> = {
  '/about': {
    title: 'About',
    description: 'Meet the students behind GIKI Chronicles and find out how it started.',
  },
  '/contact': {
    title: 'Contact',
    description: 'Send GIKI Chronicles a message, share a story idea or report a problem.',
  },
  '/guide': {
    title: 'Freshman Guide',
    description:
      'What to pack, hostel rooms, societies, important contacts and answers for new GIKI students.',
  },
  '/gallery': {
    title: 'Gallery',
    description: 'Photos of the GIKI campus, its hostels, events and seasons, taken by students.',
  },
  '/map': {
    title: 'Campus Map',
    description: 'Find faculties, hostels, sports grounds and food on the GIKI campus.',
  },
  '/browse': {
    title: 'Student Stories',
    description: 'Stories, guides and insights written by GIKI students.',
  },
  '/archives': {
    title: 'Archives',
    description: 'Yearbooks and documents from the history of GIKI.',
  },
  '/login': { title: 'Log in' },
  '/signup': { title: 'Sign up' },
  '/profile': { title: 'Your profile' },
  '/write': { title: 'Write' },
  '/cms': { title: 'CMS' },
  '/admin': { title: 'Admin' },
  '/editor': { title: 'Editorial workspace' },
};

/** The title and description for a page. Articles set their own once they have loaded. */
export function pageMetaFor(pathname: string): PageMeta {
  const path = pathname.replace(/\/+$/, '') || '/';
  const section = `/${path.split('/')[1] ?? ''}`;
  const page = PAGES[path] ?? PAGES[section];
  return {
    title: page?.title ? `${page.title} | ${SITE_NAME}` : DEFAULT_META.title,
    description: page?.description ?? DEFAULT_META.description,
  };
}

export function applyPageMeta({ title, description }: PageMeta) {
  document.title = title;
  document.querySelector('meta[name="description"]')?.setAttribute('content', description);
}

/** The site answers on more than one address, so tell search engines which one counts. */
export function applyCanonicalUrl(pathname: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  link.href = SITE_URL + pathname;
}
