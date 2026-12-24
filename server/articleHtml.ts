import { SITE_NAME, SITE_URL } from '../src/utils/site.js';
import type { ArticleEntry, ArticleSummary } from './articles.js';

const MAX_DESCRIPTION = 200;

export function escapeMarkup(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shorten(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const characters = [...clean];
  if (characters.length <= MAX_DESCRIPTION) return clean;
  const cut = characters.slice(0, MAX_DESCRIPTION - 1).join('');
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** The header image in the shape link previews use, or null to keep the picture of the campus. */
function previewImage(photoUrl: string): { url: string; cropped: boolean } | null {
  if (!/^https?:\/\//i.test(photoUrl)) return null;
  if (photoUrl.startsWith('https://res.cloudinary.com/') && photoUrl.includes('/image/upload/')) {
    const crop = '/image/upload/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg/';
    return { url: photoUrl.replace('/image/upload/', crop), cropped: true };
  }
  return { url: photoUrl, cropped: false };
}

/** Puts the article's own title, summary and picture into the page that every visitor gets. */
export function withArticleMeta(page: string, id: string, article: ArticleSummary): string {
  const description =
    shorten(article.description) ||
    (article.authorName ? `By ${article.authorName} on ${SITE_NAME}` : `An article on ${SITE_NAME}`);
  const url = `${SITE_URL}/posts/${encodeURIComponent(id)}`;
  const image = previewImage(article.photoUrl);

  const set = (html: string, attribute: string, value: string) =>
    html.replace(
      new RegExp(`(<meta ${attribute} content=")[^"]*(")`),
      (_match, before: string, after: string) => before + escapeMarkup(value) + after,
    );
  const drop = (html: string, property: string) =>
    html.replace(new RegExp(`\\s*<meta property="${property}"[^>]*>`), '');

  let html = page.replace(
    /<title>[^<]*<\/title>/,
    () => `<title>${escapeMarkup(`${article.title} | ${SITE_NAME}`)}</title>`,
  );
  html = set(html, 'name="description"', description);
  html = set(html, 'property="og:type"', 'article');
  html = set(html, 'property="og:title"', article.title);
  html = set(html, 'property="og:description"', description);
  if (image) {
    html = set(html, 'property="og:image"', image.url);
    html = set(html, 'property="og:image:alt"', article.title);
    if (!image.cropped) {
      html = drop(drop(html, 'og:image:width'), 'og:image:height');
    }
  }
  return html.replace(
    '</head>',
    () =>
      `  <meta property="og:url" content="${escapeMarkup(url)}" />\n` +
      `    <link rel="canonical" href="${escapeMarkup(url)}" />\n  </head>`,
  );
}

export function articleSitemap(articles: ArticleEntry[]): string {
  const entries = articles.map(({ id, changedAt }) => {
    const loc = escapeMarkup(`${SITE_URL}/posts/${encodeURIComponent(id)}`);
    const lastmod = changedAt ? `\n    <lastmod>${escapeMarkup(changedAt.slice(0, 10))}</lastmod>` : '';
    return `  <url>\n    <loc>${loc}</loc>${lastmod}\n  </url>\n`;
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    `${entries.join('')}</urlset>\n`
  );
}
