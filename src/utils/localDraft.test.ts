import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  draftSnapshot,
  isLocalDraftOutdated,
  readLocalDraft,
  writeLocalDraft,
  type DraftFields,
} from './localDraft';

const fields: DraftFields = {
  title: 'Hostel life',
  description: '',
  photoUrl: 'https://res.cloudinary.com/header.jpg',
  genre: 'General',
  tags: '',
  language: 'en',
  blocks: [
    { id: 'a', type: 'paragraph', data: { html: 'Hello' } },
    {
      id: 'b',
      type: 'image',
      data: { url: 'blob:abc', caption: 'Sunset', _file: new File([], 'a.png') },
    },
  ],
};

beforeEach(() => localStorage.clear());

describe('local drafts', () => {
  it('keeps the header image, and drops image addresses that stop working after a reload', () => {
    expect(writeLocalDraft('draft', fields, 100)).toBe(true);
    const draft = readLocalDraft('draft');
    expect(draft).toMatchObject({ photoUrl: fields.photoUrl, baseUpdatedAt: 100 });
    expect(draft?.blocks?.[1].data).toEqual({ url: '', caption: 'Sunset' });
  });

  it('reports a full browser storage instead of crashing', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(writeLocalDraft('draft', fields, undefined)).toBe(false);
    setItem.mockRestore();
  });

  it('ignores damaged data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem('draft', '{not json');
    expect(readLocalDraft('draft')).toBeNull();
  });
});

describe('draftSnapshot', () => {
  it('ignores block ids, which change on every load', () => {
    const reloaded = { ...fields, blocks: fields.blocks.map((b) => ({ ...b, id: `${b.id}2` })) };
    expect(draftSnapshot(reloaded)).toBe(draftSnapshot(fields));
  });

  it('notices a change to the header image', () => {
    expect(draftSnapshot({ ...fields, photoUrl: '' })).not.toBe(draftSnapshot(fields));
  });
});

describe('isLocalDraftOutdated', () => {
  it('is outdated once the article was saved elsewhere', () => {
    expect(isLocalDraftOutdated({ baseUpdatedAt: 100, updatedAt: 500 }, 300)).toBe(true);
    expect(isLocalDraftOutdated({ baseUpdatedAt: 300, updatedAt: 500 }, 300)).toBe(false);
  });

  it('compares by time for copies written by an older version of the site', () => {
    expect(isLocalDraftOutdated({ updatedAt: 200 }, 300)).toBe(true);
    expect(isLocalDraftOutdated({ updatedAt: 400 }, 300)).toBe(false);
    expect(isLocalDraftOutdated({}, undefined)).toBe(false);
  });
});
