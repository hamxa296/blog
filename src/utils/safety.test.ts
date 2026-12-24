import { describe, expect, it, vi } from 'vitest';
import { escapeHtml } from '../services/emailService';
import { friendlyError, isPermissionError } from './errors';
import { safeNextPath } from './navigation';
import { pageMetaFor } from './pageMeta';
import { sanitizeHtml, sanitizeUrl } from './sanitize';

vi.mock('@emailjs/browser', () => ({ default: { init: vi.fn(), send: vi.fn() } }));

describe('escapeHtml', () => {
  it('stops names and titles from adding markup to emails', () => {
    expect(escapeHtml('<a href="x">Tom & \'Jo\'</a>')).not.toMatch(/[<>"']/);
    expect(escapeHtml('Tom & Jo')).toBe('Tom &amp; Jo');
  });
});

describe('sanitize', () => {
  it('removes scripts, event handlers and dangerous links', () => {
    const html = sanitizeHtml(
      '<b onclick="x()">Hi</b><script>x()</script><img src=x onerror=x()><a href="javascript:x()">link</a>',
    );
    expect(html).toContain('<b>Hi</b>');
    expect(html).not.toMatch(/onclick|onerror|<script|<img|javascript:/i);
  });

  it('keeps normal links only', () => {
    expect(sanitizeUrl('https://giki.edu.pk/')).toBe('https://giki.edu.pk/');
    expect(sanitizeUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeUrl('blob:https://example.com/1')).toBe('');
  });
});

describe('friendlyError', () => {
  const firebaseError = (code: string) => Object.assign(new Error('Missing or insufficient permissions.'), { code });

  it('never shows the raw Firebase text', () => {
    for (const code of ['permission-denied', 'unavailable', 'failed-precondition']) {
      expect(friendlyError(firebaseError(code))).not.toContain('insufficient');
    }
    expect(isPermissionError(firebaseError('permission-denied'))).toBe(true);
  });

  it("keeps the app's own messages", () => {
    expect(friendlyError(new Error('Max file size is 10MB.'))).toBe('Max file size is 10MB.');
    expect(friendlyError(undefined, 'Try later.')).toBe('Try later.');
  });
});

describe('safeNextPath', () => {
  it('only accepts pages on this site', () => {
    expect(safeNextPath('/write?edit=1')).toBe('/write?edit=1');
    for (const next of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example']) {
      expect(safeNextPath(next)).toBe('/');
    }
  });
});

describe('pageMetaFor', () => {
  it('names each page and falls back to the site name', () => {
    expect(pageMetaFor('/browse/').title).toBe('Student Stories | GIKI Chronicles');
    expect(pageMetaFor('/editor/review/1').title).toBe('Editorial workspace | GIKI Chronicles');
    expect(pageMetaFor('/posts/1').title).toBe('GIKI Chronicles');
    expect(pageMetaFor('/').title).toBe('GIKI Chronicles');
  });
});
