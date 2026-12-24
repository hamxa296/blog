import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import writebg from "../assets/bgblog.webp";
import {
  savePostAsDraft,
  getPostForEditing,
  deletePostPermanently,
  type Post,
  type PostFeedbackEntry,
  type PostLanguage,
} from '../services/firebase';
import { submitForReview, notifyEditorByEmail } from '../services/editorialService';
import { uploadBlockImages, uploadImageToCloudinary } from '../services/cloudinary';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';
import { ImageIcon } from 'lucide-react';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { BlockEditor } from '../components/editor/BlockEditor';
import {
  type Block,
  serializeBlocks,
  deserializeContent,
  createBlock,
} from '../types/blockTypes';
import { sanitizeBlocks } from '../utils/sanitize';
import { DEFAULT_HEADER_IMAGE, POST_GENRES, isValidHeaderImage } from '../utils/posts';
import {
  draftSnapshot,
  isLocalDraftOutdated,
  readLocalDraft,
  writeLocalDraft,
  type DraftFields,
  type LocalDraft,
} from '../utils/localDraft';

/** Statuses in which an author can change the article. */
const EDITABLE_STATUSES = ['', 'draft', 'pending', 'changes_requested', 'rejected'];

const EMPTY_FIELDS: DraftFields = {
  title: '',
  description: '',
  photoUrl: '',
  genre: 'General',
  tags: '',
  language: 'en',
  blocks: [],
};

/** Fills the gaps in a copy kept on this device, which may come from an older version of the site. */
function completeDraft(draft: LocalDraft, fallback: DraftFields): DraftFields {
  return {
    title: draft.title || fallback.title,
    description: draft.description || fallback.description,
    photoUrl: draft.photoUrl ?? fallback.photoUrl,
    genre: draft.genre || fallback.genre,
    tags: draft.tags || fallback.tags,
    language: draft.language === 'ur' || draft.language === 'en' ? draft.language : fallback.language,
    blocks: draft.blocks?.length ? draft.blocks : fallback.blocks,
  };
}

function savedFields(post: Post): DraftFields {
  // Handles both block JSON and the older HTML articles
  const { blocks: loaded, isLegacy } = deserializeContent(post.content || '');
  return {
    title: post.title || '',
    description: post.description || '',
    // Saved articles without a header carry the default picture, which isn't the author's choice.
    photoUrl: post.photoUrl === DEFAULT_HEADER_IMAGE ? '' : post.photoUrl || '',
    genre: post.genre || 'General',
    tags: post.tags ? post.tags.join(', ') : '',
    language: post.language === 'ur' ? 'ur' : 'en',
    blocks:
      isLegacy && post.content
        ? [{ id: 'legacy', type: 'paragraph', data: { html: post.content } }]
        : loaded,
  };
}

export const WritePost: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const postIdToEdit = searchParams.get('edit');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [genre, setGenre] = useState('General');
  const [tags, setTags] = useState('');
  const [language, setLanguage] = useState<PostLanguage>('en');
  const [blocks, setBlocks] = useState<Block[]>([createBlock('paragraph')]);
  const [imageFile, setImageFile] = useState<File | null>(null);

  const [loading, setLoading] = useState(false);
  const [notifyEditorLoading, setNotifyEditorLoading] = useState(false);
    const [modalConfig, setModalConfig] = useState<{ isOpen: boolean; title: string; message: string; variant: 'primary' | 'danger' | 'warning'; onConfirm: () => void }>({ isOpen: false, title: '', message: '', variant: 'primary', onConfirm: () => {} });
  const [statusMsg, setStatusMsg] = useState({ text: '', type: '' });
  const [postStatus, setPostStatus] = useState<string>('');
  const [feedbackHistory, setFeedbackHistory] = useState<PostFeedbackEntry[]>([]);
  const [rejectionReason, setRejectionReason] = useState('');

  // Auto-save state
  const storageKey = postIdToEdit ? `giki_draft_${postIdToEdit}` : 'giki_draft_new';
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  /** A copy on this device that is older than the saved article. The author decides what to do with it. */
  const [outdatedCopy, setOutdatedCopy] = useState<LocalDraft | null>(null);
  /** The content as last loaded or saved. Autosave only runs once it changes. */
  const savedSnapshot = useRef('');
  const savedUpdatedAt = useRef<number | undefined>(undefined);

  const fields = useMemo<DraftFields>(
    () => ({ title, description, photoUrl, genre, tags, language, blocks }),
    [title, description, photoUrl, genre, tags, language, blocks],
  );

  const applyFields = (next: DraftFields) => {
    setTitle(next.title);
    setDescription(next.description);
    setPhotoUrl(next.photoUrl);
    setGenre(next.genre);
    setTags(next.tags);
    setLanguage(next.language);
    setBlocks(next.blocks.length > 0 ? next.blocks : [createBlock('paragraph')]);
  };

  useEffect(() => {
    let cancelled = false;
    setOutdatedCopy(null);

    const showRestored = () => {
      setStatusMsg({ text: 'Restored unsaved changes from this device.', type: 'info' });
      setTimeout(() => setStatusMsg({ text: '', type: '' }), 3000);
    };

    const loadPost = async (postId: string) => {
      setLoading(true);
      setStatusMsg({ text: 'Loading post...', type: 'info' });
      try {
        const res = await getPostForEditing(postId);
        if (cancelled) return;
        if (!res.success || !res.post) {
          setStatusMsg({ text: res.error || 'Failed to load post.', type: 'error' });
          return;
        }
        const post = res.post as Post;
        const saved = savedFields(post);
        const updatedAt = post.updatedAt?.toMillis?.();
        savedUpdatedAt.current = updatedAt;
        savedSnapshot.current = draftSnapshot({
          ...saved,
          blocks: saved.blocks.length > 0 ? saved.blocks : [createBlock('paragraph')],
        });
        setPostStatus(post.status || '');
        setFeedbackHistory(post.feedbackHistory || []);
        setRejectionReason(post.rejectionReason || '');
        setStatusMsg({ text: '', type: '' });

        const local = readLocalDraft(storageKey);
        const restored = local && completeDraft(local, saved);
        if (
          !restored ||
          !EDITABLE_STATUSES.includes(post.status) ||
          draftSnapshot(restored) === savedSnapshot.current
        ) {
          localStorage.removeItem(storageKey);
          applyFields(saved);
        } else if (isLocalDraftOutdated(local, updatedAt)) {
          setOutdatedCopy(local);
          applyFields(saved);
        } else {
          applyFields(restored);
          showRestored();
        }
      } catch (err: unknown) {
        if (cancelled) return;
        setStatusMsg({
          text: err instanceof Error ? err.message : 'Error loading post.',
          type: 'error',
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    if (postIdToEdit) {
      void loadPost(postIdToEdit);
    } else {
      savedUpdatedAt.current = undefined;
      savedSnapshot.current = draftSnapshot({ ...EMPTY_FIELDS, blocks: [createBlock('paragraph')] });
      setPostStatus('');
      setFeedbackHistory([]);
      setRejectionReason('');
      const local = readLocalDraft(storageKey);
      applyFields(local ? completeDraft(local, EMPTY_FIELDS) : EMPTY_FIELDS);
      if (local) showRestored();
    }

    return () => {
      cancelled = true;
    };
  }, [postIdToEdit, storageKey]);

  const isLocked = !EDITABLE_STATUSES.includes(postStatus);

  // Auto-save to this device, once the author has changed something.
  useEffect(() => {
    if (isLocked || loading) return;
    if (draftSnapshot(fields) === savedSnapshot.current) return;

    const handler = setTimeout(() => {
      setIsAutoSaving(true);
      if (writeLocalDraft(storageKey, fields, savedUpdatedAt.current)) setLastSaved(new Date());
      setIsAutoSaving(false);
    }, 3000); // 3-second debounce

    return () => clearTimeout(handler);
  }, [fields, storageKey, isLocked, loading]);

  // Closing the tab right after typing shouldn't lose the last few seconds.
  useEffect(() => {
    if (isLocked || loading) return;
    const saveNow = () => {
      if (draftSnapshot(fields) !== savedSnapshot.current) {
        writeLocalDraft(storageKey, fields, savedUpdatedAt.current);
      }
    };
    window.addEventListener('pagehide', saveNow);
    return () => window.removeEventListener('pagehide', saveNow);
  }, [fields, storageKey, isLocked, loading]);

  const restoreOutdatedCopy = () => {
    if (!outdatedCopy) return;
    applyFields(completeDraft(outdatedCopy, fields));
    setOutdatedCopy(null);
  };

  const discardOutdatedCopy = () => {
    localStorage.removeItem(storageKey);
    setOutdatedCopy(null);
  };

  /** Records that what is on screen is now saved, so autosave waits for the next change. */
  const markSaved = (savedPhotoUrl: string, content: string) => {
    localStorage.removeItem(storageKey);
    setOutdatedCopy(null);
    savedSnapshot.current = draftSnapshot({
      ...fields,
      photoUrl: savedPhotoUrl === DEFAULT_HEADER_IMAGE ? '' : savedPhotoUrl,
      blocks: JSON.parse(content) as Block[],
    });
  };

  /** Uploads a newly chosen header image. Returns null, with a message shown, when that fails. */
  const getHeaderImage = async (): Promise<string | null> => {
    if (imageFile) {
      const uploadRes = await uploadImageToCloudinary(imageFile);
      if (!uploadRes.success || !uploadRes.imageUrl) {
        setStatusMsg({ text: 'Failed to upload header image: ' + uploadRes.error, type: 'error' });
        return null;
      }
      setPhotoUrl(uploadRes.imageUrl);
      setImageFile(null);
      return uploadRes.imageUrl;
    }
    if (!isValidHeaderImage(photoUrl)) {
      setStatusMsg({
        text: 'The header image must be a web address that starts with https://. Fix it, or leave it empty.',
        type: 'error',
      });
      return null;
    }
    return photoUrl.trim() || DEFAULT_HEADER_IMAGE;
  };

  /** Uploads images inside the article. Returns null, with a message shown, when any of them fails. */
  const getContentString = async (): Promise<string | null> => {
    const uploaded = await uploadBlockImages(blocks);
    if (uploaded.error) {
      setBlocks(uploaded.blocks);
      setStatusMsg({
        text: `An image in your article didn't upload, so nothing was saved yet. ${uploaded.error} Try again, or remove the image.`,
        type: 'error',
      });
      return null;
    }

    const cleanBlocks = sanitizeBlocks(uploaded.blocks);
    setBlocks(cleanBlocks);
    return serializeBlocks(cleanBlocks);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (title.trim() === '') {
      setStatusMsg({ text: 'Title is required.', type: 'error' });
      return;
    }

    setLoading(true);
    setStatusMsg({ text: 'Uploading and submitting...', type: 'info' });

    try {
      const finalPhotoUrl = await getHeaderImage();
      if (finalPhotoUrl === null) return;

      const content = await getContentString();
      if (content === null) return;

      const res = await submitForReview({
        title,
        content,
        description,
        photoUrl: finalPhotoUrl,
        genre,
        tags,
        language,
        postId: postIdToEdit,
      });

      if (res.success) {
        markSaved(finalPhotoUrl, content);
        const isResubmit = postStatus === 'changes_requested';
        setPostStatus('pending');
        setStatusMsg({
          text: isResubmit
            ? 'Resubmitted to your editor. They have been notified.'
            : res.error || 'Article submitted for review. An editor has been allotted.',
          type: 'success',
        });
        setTimeout(() => navigate('/profile'), 2000);
      } else {
        setStatusMsg({ text: res.error || 'Failed to submit post.', type: 'error' });
      }
    } catch (err: unknown) {
      setStatusMsg({ text: err instanceof Error ? err.message : 'An error occurred.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDraft = async (shouldPreview: boolean = false) => {
    if (loading) return;
    if (title.trim() === '') {
      setStatusMsg({ text: 'Title is required to save a draft.', type: 'error' });
      return;
    }
    setLoading(true);
    setStatusMsg({ text: 'Saving draft...', type: 'info' });

    try {
      const finalPhotoUrl = await getHeaderImage();
      if (finalPhotoUrl === null) return;

      const content = await getContentString();
      if (content === null) return;

      const res = await savePostAsDraft(
        { title, content, description, photoUrl: finalPhotoUrl, genre, tags, language },
        postIdToEdit,
      );

      if (res.success) {
        markSaved(finalPhotoUrl, content);
        const targetId = res.postId || postIdToEdit;
        if (shouldPreview) {
          setStatusMsg({ text: 'Draft saved. Redirecting to preview...', type: 'success' });
          if (!postIdToEdit && targetId) {
            window.history.replaceState(null, '', `/write?edit=${targetId}`);
          }
          navigate(`/posts/${targetId}`);
        } else {
          setStatusMsg({ text: 'Draft saved!', type: 'success' });
          if (!postIdToEdit && targetId) {
            navigate(`/write?edit=${targetId}`);
          } else if (postIdToEdit) {
            const saved = await getPostForEditing(postIdToEdit);
            if (saved.success && saved.post) {
              savedUpdatedAt.current = saved.post.updatedAt?.toMillis?.();
              setPostStatus(saved.post.status);
            }
          }
        }
      } else {
        setStatusMsg({ text: res.error || 'Failed to save draft.', type: 'error' });
      }
    } catch (err: unknown) {
      setStatusMsg({ text: err instanceof Error ? err.message : 'An error occurred.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  /** Saving a submitted article turns it back into a draft, so check that's intended. */
  const requestSaveDraft = (shouldPreview: boolean) => {
    if (postStatus !== 'pending') {
      void handleSaveDraft(shouldPreview);
      return;
    }
    setModalConfig({
      isOpen: true,
      title: 'Take this article out of review?',
      message:
        'It is waiting for an editor. Saving it as a draft takes it out of the queue until you submit it again.',
      variant: 'warning',
      onConfirm: () => {
        setModalConfig(prev => ({ ...prev, isOpen: false }));
        void handleSaveDraft(shouldPreview);
      },
    });
  };

  const handleDeleteDraft = () => {
    if (!postIdToEdit || loading) return;
    
    setModalConfig({
      isOpen: true,
      title: "Delete Draft",
      message: "Are you sure you want to permanently delete this draft?",
      variant: 'danger',
      onConfirm: async () => {
        setModalConfig(prev => ({ ...prev, isOpen: false }));
        setLoading(true);
        try {
          const res = await deletePostPermanently(postIdToEdit);
          if (res.success) {
            localStorage.removeItem(storageKey);
            setStatusMsg({ text: 'Draft deleted.', type: 'success' });
            setTimeout(() => navigate('/profile'), 1500);
          } else {
            setStatusMsg({ text: res.error || 'Failed to delete.', type: 'error' });
          }
        } catch (err: unknown) {
          setStatusMsg({ text: err instanceof Error ? err.message : 'An error occurred.', type: 'error' });
        } finally {
          setLoading(false);
        }
      }
    });
  };

  const handleNotifyEditor = async () => {
    if (!postIdToEdit || notifyEditorLoading) return;
    setNotifyEditorLoading(true);
    setStatusMsg({ text: 'Notifying your editor...', type: 'info' });
    try {
      const res = await notifyEditorByEmail(postIdToEdit);
      if (res.success) {
        setStatusMsg({ text: 'Your editor has been notified via email.', type: 'success' });
      } else {
        setStatusMsg({ text: res.error || 'Failed to notify editor.', type: 'error' });
      }
    } catch (err: unknown) {
      setStatusMsg({ text: err instanceof Error ? err.message : 'An error occurred.', type: 'error' });
    } finally {
      setNotifyEditorLoading(false);
    }
  };

  return (
    <main className="relative min-h-[100dvh] w-full flex flex-col items-center pb-24">
      <ConfirmModal 
        isOpen={modalConfig.isOpen}
        title={modalConfig.title}
        message={modalConfig.message}
        variant={modalConfig.variant}
        onConfirm={modalConfig.onConfirm}
        onCancel={() => setModalConfig(prev => ({ ...prev, isOpen: false }))}
      />
      {/* Fixed background layer: perfectly immune to scroll-zoom bugs and works flawlessly now that Framer Motion filter is cleared in App.tsx */}
      <div 
        className="fixed inset-0 w-full h-full -z-10 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${writebg})` }}
      />

      <div className="flex-1 w-full flex flex-col items-center px-4 pt-16">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-semibold text-white drop-shadow-sm">
            {postIdToEdit ? 'Edit Article' : 'Write a Chronicle'}
          </h1>
          <p className="mt-2 text-neutral-300 text-sm">
            Build your story block by block — paragraphs, quotes, callouts, CTAs & more.
          </p>
        </div>

        {/* Status message */}
        {statusMsg.text && (
          <div
            className={cn(
              'mb-4 w-full max-w-[95vw] md:max-w-[85vw] lg:max-w-[75vw] xl:max-w-5xl text-center py-3 px-4 rounded-xl text-sm border',
              statusMsg.type === 'success' && 'text-green-300 bg-green-950/40 border-green-500/30',
              statusMsg.type === 'error' && 'text-red-300 bg-red-950/40 border-red-500/30',
              statusMsg.type === 'info' && 'text-neutral-200 bg-black/40 border-neutral-700',
            )}
          >
            {statusMsg.text}
          </div>
        )}

        {(postStatus === 'changes_requested' || postStatus === 'rejected') && (
          <div className="mb-4 w-full max-w-[95vw] md:max-w-[85vw] lg:max-w-[75vw] xl:max-w-5xl rounded-xl border border-orange-500/40 bg-orange-950/40 backdrop-blur-sm p-4 space-y-2 sticky top-4 z-20">
            <p className="text-[10px] uppercase tracking-widest text-orange-300 font-medium">
              {postStatus === 'rejected' ? 'Submission Rejected' : 'Editor Feedback'}
            </p>
            {(() => {
              const latest = [...feedbackHistory].reverse()[0];
              const text = latest?.feedbackText || rejectionReason;
              if (!text) {
                return (
                  <p className="text-sm text-orange-100/80">
                    Your editor requested changes. Update the article and resubmit.
                  </p>
                );
              }
              return (
                <>
                  {latest?.editorName && (
                    <p className="text-xs text-orange-200/70">From {latest.editorName}</p>
                  )}
                  <p className="text-sm text-orange-50 whitespace-pre-wrap leading-relaxed">{text}</p>
                </>
              );
            })()}
            {feedbackHistory.length > 1 && (
              <details className="text-xs text-orange-200/70">
                <summary className="cursor-pointer">Earlier feedback rounds ({feedbackHistory.length - 1})</summary>
                <ul className="mt-2 space-y-2">
                  {[...feedbackHistory].reverse().slice(1).map((entry) => (
                    <li key={entry.id} className="border-t border-orange-500/20 pt-2 whitespace-pre-wrap">
                      <span className="font-medium text-orange-200">{entry.editorName}: </span>
                      {entry.feedbackText}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {isLocked && (
          <div className="mb-4 w-full max-w-[95vw] md:max-w-[85vw] lg:max-w-[75vw] xl:max-w-5xl rounded-xl border border-sky-500/40 bg-sky-950/95 p-4 text-sm text-sky-100">
            {postStatus === 'under_review'
              ? "An editor is reviewing this article, so it can't be changed right now. You'll be notified when they publish it or ask for changes."
              : "This article is published, so it can't be edited here. To change something, use the contact page."}
          </div>
        )}

        {outdatedCopy && (
          <div className="mb-4 w-full max-w-[95vw] md:max-w-[85vw] lg:max-w-[75vw] xl:max-w-5xl rounded-xl border border-amber-500/40 bg-amber-950/95 p-4 text-sm text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p>
              This device has unsaved changes
              {outdatedCopy.updatedAt ? ` from ${new Date(outdatedCopy.updatedAt).toLocaleString()}` : ''}, but
              the article has been saved since then. You're looking at the saved version.
            </p>
            <div className="flex gap-2 shrink-0">
              <Button type="button" variant="outline" onClick={restoreOutdatedCopy} className="border-amber-500/40 bg-transparent text-amber-100 hover:bg-amber-900/40 hover:text-white">
                Use this device's version
              </Button>
              <Button type="button" variant="outline" onClick={discardOutdatedCopy} className="border-neutral-700 bg-transparent text-neutral-300 hover:bg-neutral-800 hover:text-white">
                Discard it
              </Button>
            </div>
          </div>
        )}

        <form
          onSubmit={handlePublish}
          onKeyDown={(e) => {
            // Prevent accidental form submission when pressing Enter inside text inputs
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
              e.preventDefault();
            }
          }}
          className="w-full max-w-[95vw] md:max-w-[85vw] lg:max-w-[75vw] xl:max-w-5xl bg-black/80 backdrop-blur-md rounded-2xl border border-neutral-700 p-5 space-y-4"
        >
          <div inert={isLocked} className={cn('space-y-4', isLocked && 'opacity-70')}>
          {/* Language selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-neutral-500 uppercase tracking-widest shrink-0">Script</span>
            <div className="inline-flex rounded-lg border border-neutral-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={cn(
                  'px-3 py-1.5 text-sm transition-colors',
                  language === 'en'
                    ? 'bg-white text-black'
                    : 'bg-transparent text-neutral-400 hover:text-white',
                )}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLanguage('ur')}
                className={cn(
                  'px-3 py-1.5 text-sm transition-colors',
                  language === 'ur'
                    ? 'bg-white text-black'
                    : 'bg-transparent text-neutral-400 hover:text-white',
                )}
              >
                اردو
              </button>
            </div>
          </div>

          {/* Title and Autosave Status */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between border-b border-neutral-700 pb-3 gap-2">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={language === 'ur' ? 'مضمون کا عنوان...' : 'Article title...'}
              dir={language === 'ur' ? 'rtl' : 'ltr'}
              lang={language === 'ur' ? 'ur' : 'en'}
              className={cn(
                'w-full bg-transparent text-2xl font-bold text-white placeholder:text-neutral-600 focus:outline-none transition-colors',
                language === 'ur' && 'font-nastaliq text-right',
              )}
            />
            <div className="text-xs text-neutral-500 whitespace-nowrap">
              {isAutoSaving ? 'Autosaving to device...' : (lastSaved ? `Saved to device at ${lastSaved.toLocaleTimeString()}` : '')}
            </div>
          </div>

          {/* Meta row */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="relative w-full">
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="w-full appearance-none bg-black/50 border border-neutral-700 text-white rounded-lg px-4 py-2.5 pr-10 focus:outline-none text-sm"
              >
                {(POST_GENRES as readonly string[]).concat((POST_GENRES as readonly string[]).includes(genre) ? [] : genre).map(g => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center">
                <svg className="w-4 h-4 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="w-full bg-transparent border border-neutral-700 rounded-lg px-4 py-2.5 text-white placeholder:text-neutral-500 focus:outline-none text-sm"
            />
          </div>

          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={language === 'ur' ? 'مختصر خلاصہ (کارڈز میں دکھایا جائے گا)...' : 'Short summary (shown in cards)...'}
            dir={language === 'ur' ? 'rtl' : 'ltr'}
            lang={language === 'ur' ? 'ur' : 'en'}
            className={cn(
              'w-full bg-transparent border border-neutral-700 rounded-lg px-4 py-2.5 text-white placeholder:text-neutral-500 focus:outline-none text-sm',
              language === 'ur' && 'font-nastaliq text-right',
            )}
          />

          {/* Header image */}
          <div className="grid sm:grid-cols-[1fr_auto] gap-3">
            <input
              type="text"
              inputMode="url"
              aria-label="Header image URL"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="Header image URL..."
              className="w-full bg-transparent border border-neutral-700 rounded-lg px-4 py-2.5 text-white placeholder:text-neutral-500 focus:outline-none text-sm"
            />
            <div className="relative flex items-center justify-center bg-black/50 border border-neutral-700 rounded-lg px-4 py-2.5 hover:bg-neutral-800 transition-colors cursor-pointer group overflow-hidden">
              <input
                type="file"
                accept="image/*"
                onChange={(e) => { if (e.target.files?.[0]) setImageFile(e.target.files[0]); }}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
              />
              <div className="flex items-center gap-2 text-sm text-neutral-300 group-hover:text-white">
                <ImageIcon className="w-4 h-4" />
                <span className="truncate max-w-[120px]">{imageFile ? imageFile.name : 'Upload Image'}</span>
              </div>
            </div>
          </div>

          {/* ── Block Editor ── */}
          <div
            className={cn(
              'border border-neutral-700 rounded-xl p-3 bg-black/30 min-h-[280px]',
              language === 'ur' && 'font-nastaliq',
            )}
            dir={language === 'ur' ? 'rtl' : 'ltr'}
            lang={language === 'ur' ? 'ur' : 'en'}
          >
            {loading && blocks.length === 0 ? (
              <div className="flex items-center justify-center h-40 text-neutral-500 text-sm">Loading content...</div>
            ) : (
              <BlockEditor blocks={blocks} onChange={setBlocks} />
            )}
          </div>

          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2 justify-between pt-1">
            <div className="flex gap-2">
              <Link
                to="/profile"
                className="inline-flex items-center justify-center rounded-lg border border-neutral-700 px-4 py-2 text-sm text-neutral-300 hover:bg-neutral-700 transition-colors"
              >
                Cancel
              </Link>
              {postIdToEdit && postStatus === 'draft' && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDeleteDraft}
                  disabled={loading}
                  className="border-red-900/50 bg-red-950/30 text-red-400 hover:text-red-300 hover:bg-red-900/50"
                >
                  Delete Draft
                </Button>
              )}
              {postIdToEdit && postStatus === 'changes_requested' && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleNotifyEditor}
                  disabled={notifyEditorLoading || loading}
                  className="border-amber-700/60 bg-amber-950/30 text-amber-400 hover:text-amber-300 hover:bg-amber-900/40"
                >
                  {notifyEditorLoading ? 'Notifying...' : '📬 Notify Editor'}
                </Button>
              )}
            </div>
            {!isLocked && <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => requestSaveDraft(true)}
                disabled={loading}
                className="border-neutral-700 bg-neutral-800/80 text-white hover:text-white hover:bg-neutral-700"
              >
                Preview
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => requestSaveDraft(false)}
                disabled={loading}
                className="border-neutral-700 bg-black/50 text-neutral-300 hover:text-white hover:bg-neutral-700"
              >
                Save Draft
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="bg-white text-black hover:bg-neutral-200"
              >
                {loading
                  ? 'Submitting...'
                  : postStatus === 'changes_requested'
                    ? 'Resubmit to Editor'
                    : 'Submit for Review'}
              </Button>
            </div>}
          </div>
        </form>
      </div>
    </main>
  );
};
