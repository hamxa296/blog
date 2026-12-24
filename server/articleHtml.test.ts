// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { articleSitemap, withArticleMeta } from './articleHtml';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const article = {
  title: 'Life at GIKI',
  description: 'A first year in Topi.',
  photoUrl: 'https://res.cloudinary.com/demo/image/upload/v1/photo.png',
  authorName: 'Aisha',
};

const meta = (html: string, name: string) =>
  html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];

describe('withArticleMeta', () => {
  it('replaces every default the link preview uses', () => {
    const html = withArticleMeta(page, 'abc', article);
    expect(html).toContain('<title>Life at GIKI | GIKI Chronicles</title>');
    expect(meta(html, 'description')).toBe('A first year in Topi.');
    expect(meta(html, 'og:type')).toBe('article');
    expect(meta(html, 'og:title')).toBe('Life at GIKI');
    expect(meta(html, 'og:description')).toBe('A first year in Topi.');
    expect(meta(html, 'og:image')).toBe(
      'https://res.cloudinary.com/demo/image/upload/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg/v1/photo.png',
    );
    expect(meta(html, 'og:image:alt')).toBe('Life at GIKI');
    expect(meta(html, 'og:url')).toBe('https://www.gikichronicles.com/posts/abc');
    expect(html).toContain('<link rel="canonical" href="https://www.gikichronicles.com/posts/abc" />');
  });

  it('keeps the page itself, so it still opens as normal', () => {
    const html = withArticleMeta(page, 'abc', article);
    expect(html.slice(html.indexOf('</head>'))).toBe(page.slice(page.indexOf('</head>')));
  });

  it('cannot be broken out of by the text of an article', () => {
    const html = withArticleMeta(page, 'a"><script>', {
      ...article,
      title: '"><script>alert(1)</script> $& $1',
      description: `</title><img src=x onerror="alert('1')">`,
      photoUrl: 'https://example.com/a.jpg"><script>',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(meta(html, 'og:title')).toBe('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&amp; $1');
  });

  it('drops the picture size when it is not known', () => {
    const html = withArticleMeta(page, 'abc', { ...article, photoUrl: 'https://example.com/a.jpg' });
    expect(meta(html, 'og:image')).toBe('https://example.com/a.jpg');
    expect(meta(html, 'og:image:width')).toBeUndefined();
    expect(meta(html, 'og:image:height')).toBeUndefined();
  });

  it.each(['', '/background.webp', 'data:image/png;base64,AAAA'])(
    'keeps the default picture when the article has %j',
    (photoUrl) => {
      const html = withArticleMeta(page, 'abc', { ...article, photoUrl });
      expect(meta(html, 'og:image')).toBe(meta(page, 'og:image'));
      expect(meta(html, 'og:image:width')).toBe('1200');
    },
  );

  it('names the author when there is no summary, and shortens long ones', () => {
    const summary = (description: string) =>
      meta(withArticleMeta(page, 'abc', { ...article, description }), 'og:description') ?? '';
    expect(summary('')).toBe('By Aisha on GIKI Chronicles');
    const long = summary('word '.repeat(100));
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long.endsWith('word…')).toBe(true);
  });
});

describe('articleSitemap', () => {
  it('lists each article with the day it last changed', () => {
    const xml = articleSitemap([
      { id: 'one', changedAt: '2026-10-06T08:30:00.123Z' },
      { id: 'two & three' },
    ]);
    const doc = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc);
    expect(doc).toEqual([
      'https://www.gikichronicles.com/posts/one',
      'https://www.gikichronicles.com/posts/two%20%26%20three',
    ]);
    expect(xml.match(/<lastmod>/g)).toHaveLength(1);
    expect(xml).toContain('<lastmod>2026-10-06</lastmod>');
  });
});
