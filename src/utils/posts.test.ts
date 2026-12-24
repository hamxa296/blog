import { describe, expect, it } from 'vitest';
import { genresInUse, isValidHeaderImage, publishedDate, sortByPublished } from './posts';

const at = (seconds: number) => ({ seconds });

describe('sortByPublished', () => {
  it('puts an article that was approved late above one published earlier', () => {
    const early = { id: 'early', createdAt: at(50), publishedAt: at(60) };
    const approvedLate = { id: 'late', createdAt: at(10), publishedAt: at(100) };
    expect(sortByPublished([early, approvedLate]).map((p) => p.id)).toEqual(['late', 'early']);
  });

  it('uses the creation date for older articles without a published date', () => {
    const old = { id: 'old', createdAt: at(70) };
    const recent = { id: 'recent', createdAt: at(1), publishedAt: at(80) };
    const undated = { id: 'undated', createdAt: null };
    expect(sortByPublished([undated, old, recent]).map((p) => p.id)).toEqual([
      'recent',
      'old',
      'undated',
    ]);
    expect(publishedDate(old)).toEqual(at(70));
  });

  it('leaves the original list alone', () => {
    const posts = [{ createdAt: at(1) }, { createdAt: at(2) }];
    sortByPublished(posts);
    expect(posts[0].createdAt.seconds).toBe(1);
  });
});

describe('genresInUse', () => {
  it('lists the standard genres first and keeps older ones', () => {
    const posts = [
      { genre: 'Poetry' },
      { genre: 'Sports' },
      { genre: 'General' },
      { genre: 'sports ' },
      { genre: '' },
      {},
    ];
    expect(genresInUse(posts)).toEqual(['General', 'Sports', 'Poetry']);
  });
});

describe('isValidHeaderImage', () => {
  it.each(['', '  ', '/background.webp', 'https://res.cloudinary.com/a.jpg'])('accepts %j', (url) => {
    expect(isValidHeaderImage(url)).toBe(true);
  });
  it.each(['photo.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA'])('refuses %j', (url) => {
    expect(isValidHeaderImage(url)).toBe(false);
  });
});
