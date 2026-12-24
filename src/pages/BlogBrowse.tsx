import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getApprovedPosts, type Post } from '../services/firebase';
import { trackActivity } from '../services/analyticsService';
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

const matchesSearch = (post: Post, searchTerm: string) => {
  const term = searchTerm.toLowerCase();

  return (
    post.title.toLowerCase().includes(term) ||
    post.description.toLowerCase().includes(term) ||
    post.authorName.toLowerCase().includes(term) ||
    post.tags.some((tag) => tag.toLowerCase().includes(term))
  );
};

export const BlogBrowse: React.FC = () => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const genres = ['all', 'Academic', 'Cultural', 'Sports', 'General'];

  useEffect(() => {
    const fetchPosts = async () => {
      setLoading(true);

      try {
        const res = await getApprovedPosts();

        if (res.success && res.posts) {
          setPosts(res.posts);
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
    if (genre !== 'all') {
      trackActivity('blog_filter', 'blog', `Filtered by: ${genre}`, '/browse', {
        genre,
      });
    }
  };

  const filteredPosts = posts.filter((post) => {
    if (
      selectedGenre !== 'all' &&
      post.genre.toLowerCase() !== selectedGenre.toLowerCase()
    ) {
      return false;
    }

    return !searchTerm.trim() || matchesSearch(post, searchTerm);
  });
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
  
      <div className="max-w-6xl mx-auto px-4 pt-8">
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
  
        <div className="flex flex-col sm:flex-row gap-4 mb-6">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search chronicles..."
            className="flex-1 bg-card/50 border border-border/50 backdrop-blur-sm rounded-full px-5 py-3 text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary/50 text-sm font-light"
          />
  
          <div className="flex flex-wrap gap-2">
            {genres.map((genre) => (
              <button
                key={genre}
                type="button"
                onClick={() => handleGenreChange(genre)}
                className={`px-4 py-2 rounded-full text-[10px] uppercase tracking-widest font-medium transition border ${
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
  
      <BlogSection posts={filteredPosts} loading={loading} />
  
      {!isMobile && (
        <div className="relative z-20">
          <Footer />
        </div>
      )}
  
      {isMobile && <MobileFooter />}
    </main>
    );
  };