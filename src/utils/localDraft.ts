import type { Block } from '../types/blockTypes';
import type { PostLanguage } from '../services/firebase';

export interface DraftFields {
  title: string;
  description: string;
  photoUrl: string;
  genre: string;
  tags: string;
  language: PostLanguage;
  blocks: Block[];
}

export interface LocalDraft extends Partial<DraftFields> {
  /** When this copy was written, in milliseconds on this device's clock. */
  updatedAt?: number;
  /** `updatedAt` of the saved article this copy was based on, in milliseconds. */
  baseUpdatedAt?: number;
}

/** Drops what can't survive a page reload: File objects and their temporary blob: addresses. */
export function toStorableBlocks(blocks: Block[]): Block[] {
  return blocks.map((block) => {
    if (block.type !== 'image') return block;
    const { url, caption } = block.data;
    return { ...block, data: { url: url.startsWith('blob:') ? '' : url, caption } };
  });
}

/** Identifies a draft's content, so an unchanged draft isn't saved again. */
export function draftSnapshot(fields: DraftFields): string {
  const { title, description, photoUrl, genre, tags, language, blocks } = fields;
  return JSON.stringify([
    title,
    description,
    photoUrl,
    genre,
    tags,
    language,
    // Block ids are regenerated on load, so they don't count as a change.
    toStorableBlocks(blocks).map(({ type, data }) => [type, data]),
  ]);
}

export function readLocalDraft(key: string): LocalDraft | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return parsed && typeof parsed === 'object' ? (parsed as LocalDraft) : null;
  } catch (err) {
    console.error('Failed to read local draft', err);
    return null;
  }
}

/** Returns false when the browser refuses, for example because its storage is full. */
export function writeLocalDraft(
  key: string,
  fields: DraftFields,
  baseUpdatedAt: number | undefined,
): boolean {
  const draft: LocalDraft = {
    ...fields,
    blocks: toStorableBlocks(fields.blocks),
    updatedAt: Date.now(),
    baseUpdatedAt,
  };
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch (err) {
    console.error('Failed to save local draft', err);
    return false;
  }
}

/**
 * True when the article was saved somewhere else after this local copy was started,
 * so restoring the copy without asking would hide newer work.
 */
export function isLocalDraftOutdated(
  draft: LocalDraft,
  savedUpdatedAt: number | undefined,
): boolean {
  if (savedUpdatedAt === undefined) return false;
  // Copies written before `baseUpdatedAt` existed can only be compared by time.
  return savedUpdatedAt > (draft.baseUpdatedAt ?? draft.updatedAt ?? 0);
}
