import { useEffect, useRef } from 'react';
import { trackActivity } from '../services/analyticsService';
import type { Post } from '../services/firebase';
import { calculateReadTime } from '../types/blockTypes';

/**
 * Records when a reader gets to the end of a published article. Put the
 * returned ref on an element right after the article text.
 *
 * Scrolling straight to the comments doesn't count: the reader also has to
 * spend a quarter of the estimated reading time with the page in view.
 */
export function useArticleRead(post: Post | null) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const end = endRef.current;
    if (!end || !post?.id || post.status !== 'approved') return;

    const secondsNeeded = Math.max(10, calculateReadTime(post.content) * 60 * 0.25);
    let secondsInView = 0;
    let reachedEnd = false;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) reachedEnd = true;
    });
    observer.observe(end);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') secondsInView++;
      if (!reachedEnd || secondsInView < secondsNeeded) return;
      window.clearInterval(timer);
      void trackActivity('blog_complete', 'blog', `Finished: ${post.title}`, `/posts/${post.id}`, {
        postId: post.id,
        postTitle: post.title,
        genre: post.genre,
        seconds: secondsInView,
      });
    }, 1000);

    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [post]);

  return endRef;
}
