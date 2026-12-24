import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  db,
  getPostById,
  type Post,
  checkIsBookmarked,
  toggleBookmark,
  deleteComment,
  submitContactMessage,
} from '../services/firebase';
import { trackActivity } from '../services/analyticsService';
import { useArticleRead } from '../hooks/useArticleRead';
import { MobileFooter } from '../components/nav/MobileFooter';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  serverTimestamp,
  orderBy,
} from 'firebase/firestore';
import { Badge } from '../components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Clock, ArrowLeft, BookOpen, Bookmark, Flag, Trash2 } from 'lucide-react';
import bgImage from "../assets/bgblog.webp";
import { BlockRenderer } from '../components/renderer/BlockRenderer';
import { calculateReadTime } from '../types/blockTypes';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { friendlyError } from '../utils/errors';
import { getOptimizedImageUrl } from '../utils/imageOptimization';
import { publishedDate } from '../utils/posts';

const MAX_COMMENT_LENGTH = 2000;

interface Comment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorPhotoURL?: string;
  content: string;
  createdAt: unknown;
}

export const BlogPostDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();

  const [post, setPost] = useState<Post | null>(null);
  const [postLoading, setPostLoading] = useState(true);
  const [postError, setPostError] = useState('');

  const [isBookmarked, setIsBookmarked] = useState(false);

  const [comments, setComments] = useState<Comment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentsError, setCommentsError] = useState(false);
  /** A comment the reader is about to delete or report, waiting for them to confirm. */
  const [pendingAction, setPendingAction] = useState<{
    type: 'delete' | 'report';
    comment: Comment;
  } | null>(null);
  const [reportedIds, setReportedIds] = useState<string[]>([]);
  const articleEndRef = useArticleRead(post);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    const fetchPost = async () => {
      setPostLoading(true);
      setPostError('');
      try {
        const res = await getPostById(id);
        if (cancelled) return;
        if (res.success && res.post) {
          setPost(res.post);

          // Basic SEO
          document.title = `${res.post.title} | GIKI Chronicles`;
          const metaDesc = document.querySelector('meta[name="description"]');
          if (metaDesc && res.post.description) {
            metaDesc.setAttribute('content', res.post.description);
          }

          trackActivity('blog_read', 'blog', `Read: ${res.post.title}`, `/posts/${id}`, {
            postId: id,
            postTitle: res.post.title,
            genre: res.post.genre,
            authorName: res.post.authorName,
          });
        } else {
          setPostError(res.error || 'Article not found.');
        }
      } catch (err: unknown) {
        if (!cancelled) setPostError(friendlyError(err, 'Error occurred while loading post.'));
      } finally {
        if (!cancelled) setPostLoading(false);
      }
    };

    fetchPost();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (user && id) {
      checkIsBookmarked(user.uid, id).then(setIsBookmarked);
    }
  }, [user, id]);

  useEffect(() => {
    if (!id) return;

    const q = query(
      collection(db, 'comments'),
      where('postId', '==', id),
      orderBy('createdAt', 'desc'),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: Comment[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          // One incomplete comment must not take the whole page down.
          items.push({
            id: docSnap.id,
            postId: data.postId,
            authorId: data.authorId,
            authorName: String(data.authorName || 'Member'),
            authorPhotoURL: typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : '',
            content: String(data.content || data.text || ''),
            createdAt: data.createdAt,
          });
        });
        setComments(items);
        setCommentsError(false);
      },
      (error) => {
        console.error('Comments subscription error:', error);
        setCommentsError(true);
      },
    );

    return () => unsubscribe();
  }, [id]);

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || commentInput.trim() === '' || !id) return;
    if (post?.status !== 'approved') return; // Double check in handler

    setCommentSubmitting(true);

    try {
      await addDoc(collection(db, 'comments'), {
        postId: id,
        authorId: user.uid,
        authorName: user.displayName || user.email?.split('@')[0] || 'User',
        authorPhotoURL: user.photoURL || '',
        content: commentInput.trim(),
        createdAt: serverTimestamp(),
      });
      trackActivity('comment', 'engagement', `Comment on: ${post?.title || 'Article'}`, `/posts/${id}`, {
        postId: id,
        authorName: user.displayName || user.email,
      });
      setCommentInput('');
    } catch (err: unknown) {
      toast.error(
        friendlyError(err, "Your comment wasn't posted. Please try again."),
      );
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingAction || !user) return;
    const { type, comment } = pendingAction;
    setPendingAction(null);

    if (type === 'delete') {
      const res = await deleteComment(comment.id);
      if (res.success) toast.success('Comment deleted.');
      else toast.error(res.error || "The comment wasn't deleted. Please try again.");
      return;
    }

    // Reports go to the same inbox as the contact form, which admins already check.
    const res = await submitContactMessage({
      name: user.displayName || 'Member',
      email: user.email || '',
      subject: 'issue',
      message: [
        `Reported comment on "${post?.title || 'an article'}"`,
        `${window.location.origin}/posts/${id}`,
        `Written by: ${comment.authorName}`,
        '',
        comment.content.slice(0, MAX_COMMENT_LENGTH),
      ].join('\n'),
    });
    if (res.success) {
      setReportedIds((ids) => [...ids, comment.id]);
      toast.success('Thanks. An admin will look at this comment.');
    } else {
      toast.error("The report wasn't sent. Please try again later.");
    }
  };

  const handleToggleBookmark = async () => {
    if (!user || !id) return;
    
    // Optimistic UI update
    const previousState = isBookmarked;
    setIsBookmarked(!previousState);

    const res = await toggleBookmark(user.uid, id);
    if (res.success) {
      toast.success(res.isBookmarked ? 'Added to bookmarks' : 'Removed from bookmarks');
    } else {
      // Revert on failure
      setIsBookmarked(previousState);
      toast.error('Failed to update bookmark: ' + res.error);
    }
  };

  const formatDate = (timestamp: { toDate?: () => Date; seconds?: number } | null | undefined) => {
    if (!timestamp) return 'Just now';
    const date = timestamp.toDate
      ? timestamp.toDate()
      : new Date((timestamp.seconds || 0) * 1000);
    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  const formatCommentTime = (timestamp: { toDate?: () => Date; seconds?: number } | null) => {
    if (!timestamp) return 'just now';
    const date = timestamp.toDate
      ? timestamp.toDate()
      : new Date((timestamp.seconds || 0) * 1000);
    const diff = Math.max(1, Math.floor((Date.now() - date.getTime()) / 1000));

    const intervals = [
      { seconds: 31536000, label: 'y ago' },
      { seconds: 2592000, label: 'mo ago' },
      { seconds: 86400, label: 'd ago' },
      { seconds: 3600, label: 'h ago' },
      { seconds: 60, label: 'm ago' },
    ];

    for (const interval of intervals) {
      const count = Math.floor(diff / interval.seconds);
      if (count >= 1) return `${count}${interval.label}`;
    }
    return 'just now';
  };

  if (postLoading) {
    return (
      <div className="min-h-[calc(100vh-88px)] flex flex-col items-center justify-center bg-background text-foreground pb-24">
        <div className="w-12 h-12 border-4 border-border border-t-primary rounded-full animate-spin" />
        <p className="mt-4 text-muted-foreground text-sm animate-pulse">
          Retrieving post content...
        </p>
      </div>
    );
  }

  if (postError || !post) {
    return (
      <main className="container mx-auto px-6 py-20 text-center min-h-[calc(100vh-88px)] flex flex-col justify-center items-center bg-background text-foreground pb-24">
        <div className="max-w-md w-full rounded-2xl border border-border/50 bg-card/30 backdrop-blur-md p-8">
          <h1 className="text-3xl font-bold mb-4 text-destructive">Post Not Found</h1>
          <p className="text-sm text-muted-foreground mb-6">
            {postError || 'The article you are trying to view is no longer available.'}
          </p>
          <Link
            to="/browse"
            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Articles
          </Link>
        </div>
      </main>
    );
  }

  const readTime = calculateReadTime(post.content);
  const isUrdu = post.language === 'ur';

  return (
    <main className="min-h-[calc(100vh-88px)] text-foreground py-12 relative z-10 pb-24">
      {/* Fixed background layer for consistent zooming */}
      <div 
        className="fixed inset-0 w-full h-full -z-10 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${bgImage})` }}
      />
      <div className="container mx-auto px-4 md:px-6 w-full max-w-[95vw] md:max-w-[85vw] lg:max-w-[75vw] xl:max-w-5xl">
        <div className="rounded-2xl border border-border/50 bg-card/80 backdrop-blur-md overflow-hidden shadow-xl shadow-primary/5">
          {post.photoUrl && (
            <div className="relative w-full aspect-[16/9] overflow-hidden">
              <img
                src={getOptimizedImageUrl(post.photoUrl, 1600)}
                alt={post.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-background/80 to-transparent" />
              <div className="absolute bottom-4 left-4 flex flex-wrap gap-2">
                <Badge variant="secondary" className="bg-background/50 backdrop-blur-sm">
                  {post.genre}
                </Badge>
                {post.tags?.slice(0, 3).map((tag) => (
                  <Badge
                    key={tag}
                    variant="secondary"
                    className="bg-background/50 backdrop-blur-sm"
                  >
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between">
              <Link
                to="/browse"
                className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Feed
              </Link>
              {user && (
                <button
                  onClick={handleToggleBookmark}
                  className="p-2 -mr-2 rounded-full hover:bg-white/5 transition-colors group"
                  aria-label={isBookmarked ? "Remove bookmark" : "Add bookmark"}
                >
                  <Bookmark
                    className={`w-5 h-5 transition-all ${
                      isBookmarked
                        ? 'fill-primary text-primary'
                        : 'text-muted-foreground group-hover:text-foreground'
                    }`}
                  />
                </button>
              )}
            </div>

            <div
              dir={isUrdu ? 'rtl' : 'ltr'}
              lang={isUrdu ? 'ur' : 'en'}
              className={isUrdu ? 'font-nastaliq space-y-6' : 'space-y-6'}
            >
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-semibold leading-tight tracking-tight">
                {post.title}
              </h1>

              <div className="flex items-center justify-between border-y border-border/50 py-4">
                <div className="flex items-center gap-3">
                  <Avatar className="h-10 w-10 border border-border/50">
                    <AvatarImage
                      src={`https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(post.authorName || 'A')}`}
                      alt={post.authorName}
                    />
                    <AvatarFallback>{post.authorName?.[0] || 'A'}</AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col text-sm">
                    <span className="font-medium">{post.authorName}</span>
                    <span className="text-muted-foreground text-xs">
                      {formatDate(publishedDate(post) as { seconds?: number } | null)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  <span>{readTime} min read</span>
                </div>
              </div>

              {post.description && (
                <p className="text-muted-foreground text-lg leading-relaxed">
                  {post.description}
                </p>
              )}

              <BlockRenderer content={post.content} />
              <div ref={articleEndRef} />
            </div>

            <section className="border-t border-border/50 pt-8">
              <h2 className="flex items-center gap-2 text-2xl font-semibold mb-6">
                <BookOpen className="h-5 w-5" />
                Discussion
              </h2>

              {post.status !== 'approved' ? (
                <div className="mb-6 rounded-xl border border-border/50 bg-background/50 backdrop-blur-sm p-4 text-center">
                  <p className="text-muted-foreground text-sm">
                    Comments open once this article is published.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleCommentSubmit} className="mb-6">
                  <textarea
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    disabled={!user || commentSubmitting}
                    rows={4}
                    maxLength={MAX_COMMENT_LENGTH}
                    aria-label="Your comment"
                    placeholder={
                      user
                        ? 'Share your thoughts about this post...'
                        : 'Sign in to join the conversation.'
                    }
                    className="w-full rounded-xl border border-border/50 bg-background/50 backdrop-blur-sm p-4 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/50 transition-all resize-none text-sm"
                  />
                  {user ? (
                    <button
                      type="submit"
                      disabled={commentSubmitting || commentInput.trim() === ''}
                      className="mt-3 rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground shadow-lg shadow-primary/25 disabled:opacity-50"
                    >
                      {commentSubmitting ? 'Posting comment...' : 'Post Comment'}
                    </button>
                  ) : (
                    <Link
                      to={`/login?next=${encodeURIComponent(window.location.pathname)}`}
                      className="mt-3 inline-flex rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground"
                    >
                      Log in to Comment
                    </Link>
                  )}
                </form>
              )}

              <div className="space-y-4">
                {comments.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {commentsError
                      ? "The comments didn't load. Refresh the page to try again."
                      : post.status === 'approved'
                        ? 'No comments yet. Be the first to share your thoughts!'
                        : 'No comments yet.'}
                  </p>
                ) : (
                  comments.map((comment) => (
                    <div
                      key={comment.id}
                      className="rounded-xl border border-border/50 bg-card/40 backdrop-blur-sm p-4 flex gap-3 items-start"
                    >
                      <Avatar className="h-8 w-8 border border-border/50 shrink-0">
                        <AvatarImage
                          src={comment.authorPhotoURL}
                          alt={comment.authorName}
                        />
                        <AvatarFallback>
                          {comment.authorName.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-center mb-1 gap-2 flex-wrap">
                          <span className="text-sm font-semibold">
                            {comment.authorName}
                          </span>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>
                              {formatCommentTime(
                                comment.createdAt as {
                                  toDate?: () => Date;
                                  seconds?: number;
                                },
                              )}
                            </span>
                            {user && comment.authorId === user.uid && (
                              <button
                                type="button"
                                onClick={() => setPendingAction({ type: 'delete', comment })}
                                aria-label="Delete your comment"
                                title="Delete"
                                className="p-1.5 -my-1.5 rounded-full hover:text-red-400 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {user && comment.authorId !== user.uid && (
                              <button
                                type="button"
                                onClick={() => setPendingAction({ type: 'report', comment })}
                                disabled={reportedIds.includes(comment.id)}
                                aria-label={
                                  reportedIds.includes(comment.id)
                                    ? 'Comment reported'
                                    : `Report ${comment.authorName}'s comment`
                                }
                                title={reportedIds.includes(comment.id) ? 'Reported' : 'Report'}
                                className="p-1.5 -my-1.5 rounded-full hover:text-foreground transition-colors disabled:text-primary"
                              >
                                <Flag className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">
                          {comment.content}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
      <MobileFooter />
      <ConfirmModal
        isOpen={pendingAction !== null}
        title={pendingAction?.type === 'delete' ? 'Delete this comment?' : 'Report this comment?'}
        message={
          pendingAction?.type === 'delete'
            ? "It will be removed for everyone. This can't be undone."
            : 'The admins will see the comment, along with your name and email.'
        }
        confirmText={pendingAction?.type === 'delete' ? 'Delete' : 'Report'}
        variant={pendingAction?.type === 'delete' ? 'danger' : 'primary'}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setPendingAction(null)}
      />
    </main>
  );
};
