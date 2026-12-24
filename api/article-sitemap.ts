import { articleSitemap } from '../server/articleHtml.js';
import { fetchPublishedArticles } from '../server/articles.js';

/** Lists every published article for search engines, at `/sitemap-articles.xml`. */
export async function GET(): Promise<Response> {
  try {
    return new Response(articleSitemap(await fetchPublishedArticles()), {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (error) {
    console.error('Could not list the articles for the sitemap:', error);
    // Search engines keep the list they have and try again later.
    return new Response('The article list is not available right now.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '3600' },
    });
  }
}
