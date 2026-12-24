import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withArticleMeta } from '../server/articleHtml.js';
import { fetchPublishedArticle } from '../server/articles.js';

/**
 * Apps such as WhatsApp read a shared page without running it, so they would show every article as
 * just "GIKI Chronicles". `vercel.json` sends those apps here, and only those. They get the normal
 * page with the article's details filled in, or the unchanged page when the article can't be read.
 */
export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') ?? '';
  const page = await readFile(join(process.cwd(), 'dist', 'index.html'), 'utf8');

  let html = page;
  let cacheSeconds = 60;
  try {
    const article = id ? await fetchPublishedArticle(id) : null;
    if (article) {
      html = withArticleMeta(page, id, article);
      cacheSeconds = 600;
    }
  } catch (error) {
    console.error('Could not load the article for its link preview:', error);
  }

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': `public, max-age=0, s-maxage=${cacheSeconds}`,
    },
  });
}
