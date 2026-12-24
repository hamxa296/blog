import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;

/** Every write below that must succeed copies what the site itself sends. */
const PEOPLE = {
  author: { name: 'Aisha Khan' },
  // Signed up with an email address, so the account itself has no name.
  reader: {},
  editor: { name: 'Bilal' },
  editor2: { name: 'Sana' },
  moderator: { name: 'Mo' },
  admin: { name: 'Hamza' },
  blocked: { name: 'Blocked Member' },
  blockedEditor: { name: 'Blocked Editor' },
  // No record in the database yet.
  newcomer: { name: 'New Person' },
} as const;
type Person = keyof typeof PEOPLE;

const emailOf = (who: Person) => `${who.toLowerCase()}@test.local`;

function as(who: Person | 'visitor'): Firestore {
  const context =
    who === 'visitor'
      ? env.unauthenticatedContext()
      : env.authenticatedContext(who, { email: emailOf(who), ...PEOPLE[who] });
  return context.firestore() as unknown as Firestore;
}

const record = (who: Person, role: string, extra = {}) => ({
  uid: who,
  email: emailOf(who),
  displayName: who === 'reader' ? 'reader' : (PEOPLE[who] as { name: string }).name,
  photoURL: '',
  role,
  ...extra,
});

const article = (extra = {}) => ({
  title: 'An article',
  content: '[]',
  description: '',
  photoUrl: '',
  genre: 'General',
  tags: [],
  language: 'en',
  authorId: 'author',
  authorName: 'Aisha Khan',
  authorEmail: emailOf('author'),
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  status: 'pending',
  isFeatured: false,
  feedbackHistory: [],
  ...extra,
});

const photo = (extra = {}) => ({
  imageUrl: 'https://res.cloudinary.com/x/image/upload/c_limit,w_600/a.jpg',
  fullSizeUrl: 'https://res.cloudinary.com/x/image/upload/a.jpg',
  caption: 'Hills',
  category: 'General',
  cloudinaryId: 'a',
  uploaderName: 'Aisha Khan',
  uploaderId: 'author',
  isHighlighted: false,
  status: 'pending',
  createdAt: serverTimestamp(),
  ...extra,
});

const comment = (extra = {}) => ({
  postId: 'published',
  authorId: 'reader',
  authorName: 'reader',
  authorPhotoURL: '',
  content: 'Great read',
  createdAt: serverTimestamp(),
  ...extra,
});

const assignment = (editorId: string) => ({
  assignedEditorId: editorId,
  assignedEditorName: 'Bilal',
  assignedEditorEmail: `${editorId}@test.local`,
  assignedAt: serverTimestamp(),
  status: 'pending',
  updatedAt: serverTimestamp(),
});

const notification = (extra = {}) => ({
  recipientId: 'editor',
  senderId: 'author',
  senderName: 'Aisha Khan',
  postId: 'assigned',
  postTitle: 'An article',
  type: 'ARTICLE_ALLOTTED',
  message: 'New article "An article" has been allotted to your queue.',
  isRead: false,
  createdAt: serverTimestamp(),
  ...extra,
});

const visit = (extra = {}) => ({
  type: 'page_view',
  category: 'traffic',
  title: 'Home',
  path: '/',
  details: { source: 'direct', returning: false },
  sessionId: 's1',
  device: 'mobile',
  browser: 'Chrome',
  createdAt: new Date().toISOString(),
  timestamp: Date.now(),
  userEmail: null,
  userId: null,
  ...extra,
});

const message = (extra = {}) => ({
  name: 'Ali',
  email: 'ali@test.local',
  subject: 'general',
  message: 'Hello',
  attachmentUrl: '',
  createdAt: serverTimestamp(),
  ...extra,
});

const feedback = {
  id: '1_editor',
  editorId: 'editor',
  editorName: 'Bilal',
  feedbackText: 'Please shorten it',
  createdAt: Timestamp.now(),
  statusSnapshot: 'changes_requested',
};

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-giki-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const put = (path: string, data: object) => setDoc(doc(db, path), data);
    await Promise.all([
      put('users/author', record('author', 'author')),
      put('users/reader', record('reader', 'author')),
      put('users/editor', record('editor', 'editor', { editorialLoad: 1 })),
      put('users/editor2', record('editor2', 'editor', { editorialLoad: 0 })),
      put('users/moderator', record('moderator', 'moderator')),
      put('users/admin', record('admin', 'admin', { isAdmin: true })),
      put('users/blocked', record('blocked', 'author', { isBlocked: true })),
      put('users/blockedEditor', record('blockedEditor', 'editor', { isBlocked: true })),
      put('users/author/packing/list', { checkedItems: {} }),
      put('posts/published', article({ status: 'approved', createdAt: Timestamp.now() })),
      put('posts/draft', article({ status: 'draft' })),
      put('posts/submitted', article()),
      put('posts/assigned', article(assignment('editor'))),
      put('posts/reviewing', article({ ...assignment('editor'), status: 'under_review' })),
      put(
        'posts/returned',
        article({ ...assignment('editor'), status: 'changes_requested', feedbackHistory: [feedback] }),
      ),
      put('posts/blockedDraft', article({ authorId: 'blocked', status: 'draft' })),
      put('comments/one', comment()),
      put('notifications/one', notification()),
      put('galleryPhotos/approved', photo({ status: 'approved' })),
      put('galleryPhotos/pending', photo()),
      put('galleryPhotos/rejected', photo({ status: 'rejected', rejectionReason: 'Blurry' })),
      put('contact_messages/one', message()),
      put('admin_audit_log/one', { action: 'x', performerEmail: emailOf('admin'), timestamp: 1 }),
      put('analytics_events/one', visit()),
      put('site_stats/overview', { totalViews: 5 }),
    ]);
  });
});

describe('users', () => {
  it('keeps email addresses private', async () => {
    await assertFails(getDoc(doc(as('visitor'), 'users/author')));
    await assertFails(getDocs(collection(as('visitor'), 'users')));
    await assertFails(getDoc(doc(as('reader'), 'users/author')));
    await assertFails(getDocs(collection(as('reader'), 'users')));
    await assertFails(getDocs(collection(as('blockedEditor'), 'users')));
  });

  it('lets people read what the site needs', async () => {
    await assertSucceeds(getDoc(doc(as('author'), 'users/author')));
    await assertSucceeds(getDoc(doc(as('blocked'), 'users/blocked')));
    await assertSucceeds(getDoc(doc(as('newcomer'), 'users/newcomer')));
    await assertSucceeds(getDoc(doc(as('editor'), 'users/author')));
    await assertSucceeds(getDocs(query(collection(as('admin'), 'users'), orderBy('email', 'asc'))));
    const editors = await assertSucceeds(
      getDocs(query(collection(as('author'), 'users'), where('role', 'in', ['editor', 'admin']))),
    );
    expect(editors.size).toBe(4);
    await assertSucceeds(
      getDocs(
        query(collection(as('editor'), 'users'), where('role', 'in', ['editor', 'admin', 'moderator'])),
      ),
    );
  });

  it('lets a newcomer sign up, but only as themselves and without powers', async () => {
    const mine = { ...record('newcomer', 'author'), createdAt: serverTimestamp() };
    const ref = doc(as('newcomer'), 'users/newcomer');
    await assertFails(setDoc(ref, { ...mine, role: 'admin' }));
    await assertFails(setDoc(ref, { ...mine, role: 'editor' }));
    await assertFails(setDoc(ref, { ...mine, isAdmin: true }));
    await assertFails(setDoc(ref, { ...mine, email: emailOf('author') }));
    await assertFails(setDoc(doc(as('newcomer'), 'users/someoneElse'), mine));
    await assertSucceeds(setDoc(ref, mine));
  });

  it('lets people edit their own profile, but not their powers', async () => {
    const ref = doc(as('author'), 'users/author');
    await assertSucceeds(
      updateDoc(ref, {
        displayName: 'Aisha K',
        photoURL: '',
        bio: 'Hi',
        instagramUrl: '',
        twitterUrl: '',
        threadsUrl: '',
        lastUpdated: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(ref, { email: emailOf('author'), displayName: 'A', lastUpdated: serverTimestamp() }),
    );
    await assertSucceeds(updateDoc(ref, { badge: 'Contributor' }));
    for (const change of [
      { role: 'admin' },
      { isAdmin: true },
      { email: emailOf('admin') },
      { editorialLoad: 0 },
    ]) {
      await assertFails(updateDoc(ref, change));
    }
    await assertFails(updateDoc(doc(as('reader'), 'users/author'), { bio: 'x' }));
    await assertFails(updateDoc(doc(as('blocked'), 'users/blocked'), { isBlocked: false }));
    await assertFails(updateDoc(doc(as('blocked'), 'users/blocked'), { bio: 'x' }));
  });

  it('lets editors correct their own count, and admins manage everyone', async () => {
    await assertSucceeds(updateDoc(doc(as('editor'), 'users/editor'), { editorialLoad: increment(-1) }));
    await assertFails(updateDoc(doc(as('moderator'), 'users/author'), { isBlocked: true }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/author'), { role: 'editor', isAdmin: false }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/author'), { isBlocked: true }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/editor'), { editorialLoad: 3 }));
  });

  it('keeps bookmarks and packing lists to their owner', async () => {
    const mark = { userId: 'reader', postId: 'published', createdAt: serverTimestamp() };
    await assertSucceeds(getDoc(doc(as('reader'), 'users/reader/bookmarks/published')));
    await assertSucceeds(setDoc(doc(as('reader'), 'users/reader/bookmarks/published'), mark));
    await assertFails(setDoc(doc(as('reader'), 'users/author/bookmarks/published'), mark));
    await assertFails(getDoc(doc(as('reader'), 'users/author/packing/list')));
    await assertSucceeds(setDoc(doc(as('author'), 'users/author/packing/list'), { checkedItems: { a: true } }));
    await assertSucceeds(getDocs(collectionGroup(as('admin'), 'packing')));
    await assertFails(getDocs(collectionGroup(as('author'), 'packing')));
  });
});

describe('articles', () => {
  it('shows visitors only what is published', async () => {
    const posts = collection(as('visitor'), 'posts');
    await assertSucceeds(getDoc(doc(posts, 'published')));
    await assertSucceeds(
      getDocs(query(posts, where('status', '==', 'approved'), orderBy('createdAt', 'desc'))),
    );
    await assertFails(getDoc(doc(posts, 'draft')));
    await assertFails(getDocs(posts));
    await assertFails(getDoc(doc(as('reader'), 'posts/submitted')));
    await assertSucceeds(
      getDocs(query(collection(as('author'), 'posts'), where('authorId', '==', 'author'))),
    );
    await assertSucceeds(getDocs(collection(as('moderator'), 'posts')));
  });

  it('lets members start articles under their own name', async () => {
    const posts = collection(as('reader'), 'posts');
    const mine = article({
      authorId: 'reader',
      authorName: 'reader',
      authorEmail: emailOf('reader'),
    });
    await assertSucceeds(addDoc(posts, mine));
    await assertSucceeds(addDoc(posts, { ...mine, status: 'draft' }));
    await assertSucceeds(addDoc(collection(as('author'), 'posts'), article()));
    for (const change of [
      { authorName: 'Hamza' },
      { authorId: 'author' },
      { authorEmail: emailOf('admin') },
      { status: 'approved' },
      { isFeatured: true },
      { feedbackHistory: [feedback] },
      { publishedAt: serverTimestamp() },
      { reviewedBy: 'editor' },
    ]) {
      await assertFails(addDoc(posts, { ...mine, ...change }));
    }
    await assertFails(addDoc(collection(as('visitor'), 'posts'), mine));
    await assertFails(
      addDoc(
        collection(as('blocked'), 'posts'),
        article({ authorId: 'blocked', authorName: 'Blocked Member', authorEmail: '' }),
      ),
    );
  });

  it('lets authors edit and submit, step by step like the site', async () => {
    const db = as('author');
    const text = {
      title: 'New title',
      content: '[]',
      description: 'd',
      photoUrl: '',
      genre: 'Events',
      tags: ['x'],
      language: 'ur',
      updatedAt: serverTimestamp(),
    };
    await assertSucceeds(
      updateDoc(doc(db, 'posts/draft'), { ...text, authorEmail: emailOf('author'), status: 'draft' }),
    );
    await assertSucceeds(updateDoc(doc(db, 'posts/draft'), text));
    await assertSucceeds(updateDoc(doc(db, 'posts/draft'), assignment('editor')));
    await assertSucceeds(addDoc(collection(db, 'notifications'), notification({ postId: 'draft' })));

    // Sending an article back in after changes keeps the same editor.
    await assertSucceeds(updateDoc(doc(db, 'posts/returned'), text));
    await assertSucceeds(updateDoc(doc(db, 'posts/returned'), assignment('editor')));
    await assertSucceeds(
      addDoc(
        collection(db, 'notifications'),
        notification({ postId: 'returned', type: 'ARTICLE_RESUBMITTED' }),
      ),
    );
    await assertSucceeds(
      updateDoc(doc(db, 'posts/submitted'), { status: 'pending', updatedAt: serverTimestamp() }),
    );
  });

  it('keeps bylines, feedback, editors and publishing out of the author’s hands', async () => {
    const returned = doc(as('author'), 'posts/returned');
    for (const change of [
      { authorName: 'Hamza' },
      { authorId: 'reader' },
      { feedbackHistory: [] },
      { feedbackHistory: deleteField() },
      { status: 'approved' },
      { isFeatured: true },
      { publishedAt: serverTimestamp() },
      { reviewedByName: 'Hamza' },
      { assignedEditorId: 'editor2' },
      { assignedEditorId: deleteField() },
      { authorEmail: emailOf('admin') },
    ]) {
      await assertFails(updateDoc(returned, change));
    }
    await assertFails(updateDoc(doc(as('author'), 'posts/reviewing'), { title: 'x' }));
    await assertFails(updateDoc(doc(as('author'), 'posts/published'), { title: 'x' }));
    await assertFails(updateDoc(doc(as('reader'), 'posts/draft'), { title: 'x' }));
    await assertFails(updateDoc(doc(as('blocked'), 'posts/blockedDraft'), { title: 'x' }));
  });

  it('lets staff review, publish and hand over', async () => {
    const reviewed = {
      reviewedBy: 'editor',
      reviewedByName: 'Bilal',
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const assigned = doc(as('editor'), 'posts/assigned');
    await assertSucceeds(updateDoc(assigned, { status: 'under_review', updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(assigned, { ...reviewed, status: 'changes_requested', feedbackHistory: [feedback] }),
    );
    await assertSucceeds(
      updateDoc(assigned, {
        ...reviewed,
        status: 'approved',
        publishedAt: serverTimestamp(),
        rejectionReason: '',
      }),
    );
    await assertSucceeds(
      updateDoc(assigned, { authorEmail: deleteField(), assignedEditorEmail: deleteField() }),
    );
    await assertSucceeds(updateDoc(doc(as('editor'), 'posts/submitted'), assignment('editor2')));
    await assertSucceeds(
      updateDoc(doc(as('moderator'), 'posts/published'), {
        isFeatured: true,
        featuredBy: 'moderator',
        featuredAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(assigned, { authorId: 'editor' }));
    await assertFails(updateDoc(doc(as('blockedEditor'), 'posts/published'), { title: 'x' }));
  });

  it('limits deleting to staff and an author’s own drafts', async () => {
    await assertFails(deleteDoc(doc(as('author'), 'posts/published')));
    await assertFails(deleteDoc(doc(as('reader'), 'posts/draft')));
    await assertFails(deleteDoc(doc(as('blockedEditor'), 'posts/draft')));
    await assertSucceeds(deleteDoc(doc(as('author'), 'posts/draft')));
    await assertSucceeds(deleteDoc(doc(as('moderator'), 'posts/published')));
  });
});

describe('notifications', () => {
  it('lets an author tell only their own editor', async () => {
    const all = collection(as('author'), 'notifications');
    await assertSucceeds(addDoc(all, notification()));
    for (const change of [
      { recipientId: 'reader' },
      { recipientId: 'admin' },
      { senderId: 'editor' },
      { senderName: 'Hamza' },
      { type: 'ARTICLE_PUBLISHED' },
      { postId: 'submitted' },
      { postId: 'missing' },
      { isRead: true },
      { message: 'x'.repeat(2001) },
      { link: 'https://example.com' },
    ]) {
      await assertFails(addDoc(all, notification(change)));
    }
    const fromReader = { senderId: 'reader', senderName: 'reader' };
    await assertFails(addDoc(collection(as('reader'), 'notifications'), notification(fromReader)));
  });

  it('lets staff notify an author', async () => {
    const note = {
      recipientId: 'author',
      senderId: 'editor',
      senderName: 'Bilal',
      type: 'ARTICLE_PUBLISHED',
    };
    await assertSucceeds(addDoc(collection(as('editor'), 'notifications'), notification(note)));
    await assertFails(
      addDoc(
        collection(as('blockedEditor'), 'notifications'),
        notification({ ...note, senderId: 'blockedEditor', senderName: 'Blocked Editor' }),
      ),
    );
  });

  it('keeps them to the person they are for', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(as('editor'), 'notifications'),
          where('recipientId', '==', 'editor'),
          orderBy('createdAt', 'desc'),
        ),
      ),
    );
    await assertFails(getDoc(doc(as('author'), 'notifications/one')));
    await assertSucceeds(updateDoc(doc(as('editor'), 'notifications/one'), { isRead: true }));
    await assertFails(updateDoc(doc(as('editor'), 'notifications/one'), { message: 'x' }));
    await assertFails(updateDoc(doc(as('author'), 'notifications/one'), { isRead: true }));
  });
});

describe('comments', () => {
  it('takes complete comments under your own name on published articles', async () => {
    const all = collection(as('reader'), 'comments');
    await assertSucceeds(addDoc(all, comment()));
    for (const change of [
      { authorId: 'author' },
      { authorName: 'Hamza' },
      { authorName: '' },
      { content: '' },
      { content: 'x'.repeat(2001) },
      { content: 5 },
      { postId: 'draft' },
      { postId: 'missing' },
      { createdAt: Timestamp.fromMillis(0) },
      { pinned: true },
    ]) {
      await assertFails(addDoc(all, comment(change)));
    }
    const nameless: Partial<ReturnType<typeof comment>> = comment();
    delete nameless.authorName;
    await assertFails(addDoc(all, nameless));
    await assertFails(addDoc(collection(as('visitor'), 'comments'), comment()));
    await assertFails(
      addDoc(
        collection(as('blocked'), 'comments'),
        comment({ authorId: 'blocked', authorName: 'Blocked Member' }),
      ),
    );
  });

  it('accepts a name changed a moment ago', async () => {
    await assertSucceeds(updateDoc(doc(as('reader'), 'users/reader'), { displayName: 'Zara' }));
    await assertSucceeds(
      addDoc(collection(as('reader'), 'comments'), comment({ authorName: 'Zara' })),
    );
  });

  it('lets readers see them, and only the writer or staff delete them', async () => {
    await assertSucceeds(
      getDocs(query(collection(as('visitor'), 'comments'), where('postId', '==', 'published'))),
    );
    await assertFails(deleteDoc(doc(as('author'), 'comments/one')));
    await assertFails(updateDoc(doc(as('reader'), 'comments/one'), { content: 'x' }));
    await assertSucceeds(deleteDoc(doc(as('reader'), 'comments/one')));
    await assertSucceeds(addDoc(collection(as('reader'), 'comments'), comment()));
    await assertSucceeds(deleteDoc(doc(as('moderator'), 'comments/one')));
  });
});

describe('gallery', () => {
  it('shows photos to the public only once approved', async () => {
    const photos = collection(as('visitor'), 'galleryPhotos');
    await assertSucceeds(
      getDocs(query(photos, where('status', '==', 'approved'), orderBy('createdAt', 'desc'))),
    );
    await assertSucceeds(
      getDocs(query(photos, where('status', '==', 'approved'), where('isHighlighted', '==', true))),
    );
    await assertFails(getDocs(photos));
    await assertFails(getDoc(doc(photos, 'pending')));
    await assertFails(getDoc(doc(as('reader'), 'galleryPhotos/rejected')));
    await assertSucceeds(getDoc(doc(as('author'), 'galleryPhotos/rejected')));
    await assertSucceeds(
      getDocs(query(collection(as('moderator'), 'galleryPhotos'), orderBy('createdAt', 'desc'))),
    );
  });

  it('lets members upload, and staff decide', async () => {
    const all = collection(as('author'), 'galleryPhotos');
    await assertSucceeds(addDoc(all, photo()));
    await assertFails(addDoc(all, photo({ status: 'approved' })));
    await assertFails(addDoc(all, photo({ isHighlighted: true })));
    await assertFails(addDoc(all, photo({ uploaderId: 'reader' })));
    await assertFails(addDoc(all, photo({ uploaderName: 'Hamza' })));
    await assertFails(addDoc(all, photo({ imageUrl: 'javascript:alert(1)' })));
    await assertFails(updateDoc(doc(as('author'), 'galleryPhotos/pending'), { status: 'approved' }));
    await assertSucceeds(
      updateDoc(doc(as('moderator'), 'galleryPhotos/pending'), {
        status: 'approved',
        rejectionReason: '',
        reviewedBy: 'moderator',
        reviewedAt: serverTimestamp(),
      }),
    );
    await assertFails(deleteDoc(doc(as('reader'), 'galleryPhotos/rejected')));
    await assertSucceeds(deleteDoc(doc(as('author'), 'galleryPhotos/rejected')));
  });
});

describe('things anyone can send', () => {
  it('takes contact messages of a sensible size', async () => {
    const all = collection(as('visitor'), 'contact_messages');
    await assertSucceeds(addDoc(all, message()));
    const report: Partial<ReturnType<typeof message>> = message({ subject: 'issue' });
    delete report.attachmentUrl;
    await assertSucceeds(addDoc(collection(as('reader'), 'contact_messages'), report));
    await assertFails(addDoc(all, message({ message: 'x'.repeat(10001) })));
    await assertFails(addDoc(all, message({ message: { nested: true } })));
    await assertFails(addDoc(all, message({ extra: 'x' })));
    await assertFails(getDocs(all));
    await assertFails(getDocs(collection(as('moderator'), 'contact_messages')));
    await assertSucceeds(getDocs(collection(as('admin'), 'contact_messages')));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'contact_messages/one')));
  });

  it('takes visits, but not in someone else’s name', async () => {
    const all = collection(as('visitor'), 'analytics_events');
    await assertSucceeds(addDoc(all, visit()));
    await assertSucceeds(
      addDoc(collection(as('reader'), 'analytics_events'), visit({ userId: 'reader' })),
    );
    await assertFails(addDoc(all, visit({ userId: 'reader' })));
    await assertFails(addDoc(all, visit({ userEmail: emailOf('reader') })));
    await assertFails(addDoc(all, visit({ title: 'x'.repeat(301) })));
    await assertFails(addDoc(all, visit({ extra: 'x' })));
    await assertFails(getDocs(all));
    await assertSucceeds(
      getDocs(query(collection(as('admin'), 'analytics_events'), orderBy('timestamp', 'desc'))),
    );
  });

  it('takes waitlist entries and leaves the old counter alone', async () => {
    const entry = { email: 'a@test.local', source: 'relaunch-html', createdAt: Timestamp.now() };
    await assertSucceeds(addDoc(collection(as('visitor'), 'waitlist'), entry));
    await assertFails(addDoc(collection(as('visitor'), 'waitlist'), { ...entry, extra: 'x' }));
    await assertFails(updateDoc(doc(as('visitor'), 'site_stats/overview'), { totalViews: 0 }));
  });
});

describe('staff records', () => {
  it('lets all staff add to the audit log, and nobody change it', async () => {
    const entry = (who: Person) => ({
      action: 'Delete Comment',
      performedBy: who,
      performerEmail: emailOf(who),
      targetId: 'one',
      targetType: 'comment',
      details: {},
      createdAt: new Date().toISOString(),
      timestamp: Date.now(),
    });
    await assertSucceeds(addDoc(collection(as('moderator'), 'admin_audit_log'), entry('moderator')));
    await assertFails(addDoc(collection(as('moderator'), 'admin_audit_log'), entry('admin')));
    await assertFails(addDoc(collection(as('author'), 'admin_audit_log'), entry('author')));
    await assertFails(getDocs(collection(as('moderator'), 'admin_audit_log')));
    await assertSucceeds(getDocs(collection(as('admin'), 'admin_audit_log')));
    await assertFails(deleteDoc(doc(as('admin'), 'admin_audit_log/one')));
    await assertFails(updateDoc(doc(as('admin'), 'admin_audit_log/one'), { action: 'y' }));
  });

  it('lets staff add events, and only admins edit the guide', async () => {
    const event = { eventName: 'Fair', eventDate: '2027-01-01', createdAt: serverTimestamp() };
    await assertFails(addDoc(collection(as('author'), 'events'), { ...event, uploaderId: 'author' }));
    await assertSucceeds(
      addDoc(collection(as('moderator'), 'events'), { ...event, uploaderId: 'moderator' }),
    );
    const section = 'artifacts/default-app-id/public/data/freshmanGuide/what-to-pack';
    await assertSucceeds(getDoc(doc(as('visitor'), section)));
    await assertFails(setDoc(doc(as('moderator'), section), { tag: 'x' }));
    await assertSucceeds(setDoc(doc(as('admin'), section), { tag: 'x' }));
  });
});
