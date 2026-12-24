import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getApprovedPosts, type Post } from '../services/firebase';
import { trackActivity } from '../services/analyticsService';
import { genresInUse } from '../utils/posts';
import { BlogSection } from '../components/blog/BlogSection';
import { MobileFooter } from '../components/nav/MobileFooter';
import { useIsMobile } from '../hooks/useMediaQuery';
import { Footer } from '../components/nav/Footer';
import ImagesBadge from '../components/ui/ImagesBadge';
import galleryBg from "../assets/homepc.webp";
import badge1 from "../assets/1.webp";
import badge2 from "../assets/2.webp";
import badge3 from "../assets/3.webp";
import badge4 from "../assets/4.webp";
import badge5 from "../assets/5.webp";

/** How many articles to show at first, and how many each "Load more" adds. */
const PAGE_SIZE = 12;

const matchesSearch = (post: Post, searchTerm: string): boolean => {
  const term = searchTerm.toLowerCase();

  return Boolean(
    post.title?.toLowerCase().includes(term) ||
      post.description?.toLowerCase().includes(term) ||
      post.authorName?.toLowerCase().includes(term) ||
      post.tags?.some((tag) => tag.toLowerCase().includes(term)),
  );
};

export const BlogBrowse: React.FC = () => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const genres = useMemo(() => ['all', ...genresInUse(posts)], [posts]);

  useEffect(() => {
    const fetchPosts = async () => {
      setLoading(true);

      try {
        const res = await getApprovedPosts();

        if (res.success && res.posts) {
          setPosts(res.posts);
        } else {
          setLoadError(res.error || 'Something went wrong. Please try again.');
        }
      } catch (err) {
        console.error('Error loading posts:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchPosts();
  }, []);

  useEffect(() => {
    if (!searchTerm.trim() || searchTerm.trim().length < 2) return;
    const timer = setTimeout(() => {
      trackActivity('blog_search', 'blog', `Searched: "${searchTerm.trim()}"`, '/browse', {
        searchTerm: searchTerm.trim(),
        results: loading ? undefined : posts.filter((post) => matchesSearch(post, searchTerm)).length,
      });
    }, 1200);
    return () => clearTimeout(timer);
  }, [searchTerm, posts, loading]);

  const handleGenreChange = (genre: string) => {
    setSelectedGenre(genre);
    setVisibleCount(PAGE_SIZE);
    if (genre !== 'all') {
      trackActivity('blog_filter', 'blog', `Filtered by: ${genre}`, '/browse', {
        genre,
      });
    }
  };

  const filteredPosts = posts.filter((post) => {
    if (
      selectedGenre !== 'all' &&
      post.genre?.trim().toLowerCase() !== selectedGenre.toLowerCase()
    ) {
      return false;
    }

    return !searchTerm.trim() || matchesSearch(post, searchTerm);
  });

  const isFiltering = selectedGenre !== 'all' || searchTerm.trim() !== '';

  return (
    <main className="relative z-10 min-h-screen">
      {/* Fixed Background Image */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: `url(${galleryBg})`,
        }}
      />
  
      <div className="max-w-6xl mx-auto px-4 pt-20 md:pt-8">
        {!isMobile && (
          <div className="flex justify-end mb-5">
            <ImagesBadge
              label="GIKI Archives"
              images={[
                { src: badge1, alt: "Archive 1" },
                { src: badge2, alt: "Archive 2" },
                { src: badge3, alt: "Archive 3" },
                { src: badge4, alt: "Archive 4" },
                { src: badge5, alt: "Archive 5" },
              ]}
              onClick={() => navigate("/archives")}
            />
          </div>
        )}
  
        <div className="flex flex-col lg:flex-row gap-4 mb-6">
          <input
            type="search"
            aria-label="Search articles"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Search chronicles..."
            className="lg:flex-1 bg-card/50 border border-border/50 backdrop-blur-sm rounded-full px-5 py-3 text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary/50 text-sm font-light"
          />
  
          <div className="flex gap-2 -mx-4 px-4 overflow-x-auto no-scrollbar md:mx-0 md:px-0 md:flex-wrap">
            {genres.map((genre) => (
              <button
                key={genre}
                type="button"
                onClick={() => handleGenreChange(genre)}
                aria-pressed={selectedGenre === genre}
                className={`shrink-0 whitespace-nowrap px-4 py-2 rounded-full text-[10px] uppercase tracking-widest font-medium transition border ${
                  selectedGenre.toLowerCase() === genre.toLowerCase()
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card/30 text-muted-foreground border-border/50 hover:border-primary/50 backdrop-blur-sm'
                }`}
              >
                {genre === 'all' ? 'All' : genre}
              </button>
            ))}
          </div>
        </div>
      </div>
  
      <BlogSection
        posts={filteredPosts.slice(0, visibleCount)}
        loading={loading}
        error={loadError}
        emptyMessage={
          isFiltering
            ? { title: 'No matching articles', text: 'Try another word, or choose "All" to see everything.' }
            : undefined
        }
      />

      {!loading && filteredPosts.length > visibleCount && (
        <div className="flex justify-center pt-2 pb-32 md:pb-16">
          <button
            type="button"
            onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
            className="rounded-full border border-border/50 bg-card/50 backdrop-blur-sm px-6 py-3 text-xs uppercase tracking-widest font-medium text-foreground hover:border-primary/50 transition"
          >
            Load more ({filteredPosts.length - visibleCount} left)
          </button>
        </div>
      )}
  
      {!isMobile && (
        <div className="relative z-20">
          <Footer />
        </div>
      )}
  
      {isMobile && <MobileFooter />}
    </main>
    );
  };