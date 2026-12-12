/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
// src/App.tsx
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useParams, useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { Helmet, HelmetProvider } from 'react-helmet-async';
import { Search, Menu, ChevronRight, Mail, Share2, Twitter, Facebook, Linkedin, Link as LinkIcon, X, CheckCircle2, LogOut, Sparkles, Users, FileText, Activity, ShieldAlert, Award, Moon, Sun, Bookmark, BookmarkCheck } from 'lucide-react';

// Admin and auth pages are client-only — lazy load them so SSR never touches
// their dependencies (MDEditor, etc.) which have ESM circular dep issues.
const AdminDashboard = React.lazy(() => import('./pages/AdminDashboard'));
const LoginPage = React.lazy(() => import('./pages/LoginPage'));
const RegisterPage = React.lazy(() => import('./pages/RegisterPage'));
const ProfilePage = React.lazy(() => import('./pages/ProfilePage'));
const BecomeWriterPage = React.lazy(() => import('./pages/BecomeWriterPage'));
const DashboardPage = React.lazy(() => import('./pages/DashboardPage'));
const AuthorPage = React.lazy(() => import('./pages/AuthorPage'));
const BookmarksPage = React.lazy(() => import('./pages/BookmarksPage'));
const StockFinderPage = React.lazy(() => import('./pages/StockFinderPage'));

import CategoryPage from './pages/CategoryPage';
import NotFoundPage from './pages/NotFoundPage';
import { Breadcrumb } from './components/Breadcrumb';
import { supabase } from './lib/supabase';
import { getOrigin, getCurrentUrl } from './lib/ssrUtils';
import { AuthProvider, useAuth } from './components/AuthProvider';
import MarkdownRenderer from './components/MarkdownRenderer';
import { Sponsor } from './types/database.types';

// --- Global Context for Articles ---
export const ArticleContext = React.createContext<{ articles: any[], loading: boolean, refetch: () => Promise<void> }>({
  articles: [],
  loading: true,
  refetch: async () => {}
});

export const useArticles = () => React.useContext(ArticleContext);

// --- Bookmarks Hook ---
const useBookmarks = () => {
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const { user } = useAuth();

  const fetchBookmarks = useCallback(async () => {
    if (!user) { setBookmarkedIds(new Set()); return; }
    try {
      const { data } = await supabase
        .from('bookmarks')
        .select('article_id')
        .eq('user_id', user.id);
      setBookmarkedIds(new Set((data || []).map((b: any) => b.article_id)));
    } catch { /* silent */ }
  }, [user]);

  useEffect(() => { fetchBookmarks(); }, [fetchBookmarks]);

  const toggleBookmark = useCallback(async (articleId: string) => {
    if (!user) return;
    const isBookmarked = bookmarkedIds.has(articleId);
    // Optimistic update
    setBookmarkedIds(prev => {
      const next = new Set(prev);
      isBookmarked ? next.delete(articleId) : next.add(articleId);
      return next;
    });
    try {
      if (isBookmarked) {
        await supabase.from('bookmarks').delete().eq('user_id', user.id).eq('article_id', articleId);
      } else {
        await supabase.from('bookmarks').insert({ user_id: user.id, article_id: articleId });
      }
    } catch {
      // Revert on error
      fetchBookmarks();
    }
  }, [user, bookmarkedIds, fetchBookmarks]);

  const isBookmarked = useCallback((articleId: string) => bookmarkedIds.has(articleId), [bookmarkedIds]);

  return { bookmarkedIds, toggleBookmark, isBookmarked, refetch: fetchBookmarks };
};

// --- Helpers ---
/** Returns the article URL path, preferring slug over id for SEO */
const articleUrl = (a: any) => `/article/${a.slug || a.id}`;

/** Extracts the first paragraph of an article for SEO description */
const getFirstParagraph = (article: any): string => {
  if (!article) return '';
  
  let paragraph = '';
  if (article.contentStr) {
    const blocks = article.contentStr.split(/\r?\n/);
    for (const block of blocks) {
      const trimmed = block.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('>')) continue;
      if (trimmed.startsWith('-') || trimmed.startsWith('*') || /^\d+\./.test(trimmed)) continue;
      if (trimmed.startsWith('![')) continue;
      if (trimmed.startsWith('<')) continue;
      
      const cleaned = trimmed
        .replace(/!\[.*?\]\(.*?\)/g, '')
        .replace(/\[(.*?)\]\(.*?\)/g, '$1')
        .replace(/[*_`~]/g, '')
        .trim();
        
      if (cleaned.length > 20) {
        paragraph = cleaned;
        break;
      }
    }
  }
  
  if (!paragraph) {
    const arr = article.contentArr || article.content;
    if (Array.isArray(arr)) {
      for (const p of arr) {
        if (typeof p === 'string' && p.trim()) {
          const cleaned = p.trim();
          if (cleaned.length > 20) {
            paragraph = cleaned;
            break;
          }
        }
      }
    }
  }
  
  if (!paragraph && article.excerpt) {
    paragraph = article.excerpt.trim();
  }
  
  if (paragraph.length > 250) {
    return paragraph.slice(0, 247).trim() + '...';
  }
  
  return paragraph;
};

/** Resolves the article image used for social sharing (og:image).
 *  With a cover photo, the server serves it cropped to 1200×630 (/og/:id.jpg) so WhatsApp,
 *  Facebook and Telegram show the large preview card. Without one, the generated text card is used. */
const getAbsoluteImageUrl = (imgUrl: string | undefined | null, articleId: string) => {
  if (!imgUrl) {
    return `${getOrigin()}/og/${articleId}.png`;
  }
  // ?v= busts the edge/CDN cache whenever the share-image pipeline changes — bump it when it does.
  return `${getOrigin()}/og/${articleId}.jpg?v=3`;
};

// --- Mock Data ---
const CATEGORIES = ['World', 'Politics', 'Business', 'Tech', 'Science', 'Health', 'Sports', 'Arts', 'Opinion'];

const generateContent = (title: string) => [
  `${title} marks a significant turning point in recent developments. Experts and analysts have been closely monitoring the situation, noting that the implications could be far-reaching and transformative across multiple sectors.`,
  `"This is unprecedented in many ways," stated a leading researcher familiar with the matter. "We are seeing patterns that challenge our previous models and force us to rethink our long-term strategies." The data collected over the past few months supports this assertion, showing a clear deviation from historical norms.`,
  `Stakeholders are now scrambling to adjust to the new reality. While some view this as a challenge, others see it as a unique opportunity for innovation and growth. The coming weeks will be critical in determining the ultimate trajectory of these events.`,
  `As the situation continues to evolve, one thing is certain: the landscape has changed permanently. Observers advise cautious optimism while preparing for a range of possible outcomes in the near future.`
];

const ARTICLES: any[] = [
  {
    id: 'sample-1',
    title: "Global Markets Rally as Tech Sector Shows Unexpected Resilience",
    subtitle: "Despite early quarter concerns, major technology firms report record-breaking earnings, driving indices to all-time highs and easing recession fears.",
    excerpt: "Despite early quarter concerns, major technology firms report record-breaking earnings.",
    author: "Sarah Jenkins",
    role: "Senior Financial Correspondent",
    date: 'June 15, 2026',
    time: "2 hours ago",
    category: "Business",
    imageUrl: "https://picsum.photos/seed/markets/1200/800",
    contentArr: [
      "The global financial markets experienced an unprecedented surge today.",
      "At the heart of this rally are the quarterly earnings reports from the 'Big Tech' conglomerates."
    ],
    status: "published"
  },
  {
    id: 'sample-2',
    title: "New Climate Accord Reached in Geneva Summit",
    subtitle: "World leaders agree on aggressive new carbon reduction targets for 2035.",
    excerpt: "World leaders agree on aggressive new carbon reduction targets for 2035.",
    author: "David Chen",
    role: "Environmental Editor",
    date: 'June 15, 2026',
    time: "4 hours ago",
    category: "World",
    imageUrl: "https://picsum.photos/seed/climate/600/400",
    contentArr: [
      "World leaders gathered today to announce a bold new plan."
    ],
    status: "published"
  }
];

// --- Components ---

// In-memory cache + in-flight promise dedup for AdSlot sponsor queries.
// Multiple AdSlot instances on the same page share one fetch request.
let sponsorsCache: { data: Sponsor[]; expiry: number } | null = null;
const CACHE_TTL = 30000; // 30 seconds
let inFlightPromise: Promise<Sponsor[]> | null = null;
// Unique counter per AdSlot instance so each slot picks a different sponsor to display.
let nextSlotId = 0;

const fetchActiveSponsors = async (): Promise<Sponsor[]> => {
  // Return cached data if still fresh
  if (sponsorsCache && Date.now() < sponsorsCache.expiry) {
    return sponsorsCache.data;
  }
  // Dedup concurrent requests — share the same in-flight promise
  if (inFlightPromise) {
    return inFlightPromise;
  }
  inFlightPromise = (async () => {
    try {
      const { data, error } = await supabase
        .from('ad_sponsors')
        .select('*')
        .eq('is_active', true);
      if (error) throw error;
      const fetched = (data || []) as Sponsor[];
      sponsorsCache = { data: fetched, expiry: Date.now() + CACHE_TTL };
      console.log('[AdSlot] Fetched & cached ' + fetched.length + ' sponsors');
      return fetched;
    } catch (e) {
      console.warn('[AdSlot] Failed to fetch sponsors:', e);
      // Serve stale cache as fallback
      if (sponsorsCache && sponsorsCache.data.length > 0) {
        console.log('[AdSlot] Serving stale cache (' + sponsorsCache.data.length + ' sponsors)');
        return sponsorsCache.data;
      }
      return [];
    } finally {
      inFlightPromise = null;
    }
  })();
  return inFlightPromise;
};

const AdSlot = ({ width, height, format = "auto", className = "" }: { width?: string, height?: string, format?: string, className?: string }) => {
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [shouldShow, setShouldShow] = useState(false);
  const [loading, setLoading] = useState(true);
  const cycleRef = useRef<NodeJS.Timeout | null>(null);
  const slotIdRef = useRef(nextSlotId++); // unique per instance — drives index distribution

  // Determine which ad_format matches this slot's dimensions
  const slotFormat = (() => {
    const w = parseInt(width || '0');
    const h = parseInt(height || '0');
    if (w >= 600 && h <= 100) return 'horizontal';   // 728x90 leaderboard
    if (w === 320 && h === 50) return 'anchor';       // 320x50 mobile anchor
    if (w === 250 && h === 200) return 'native';      // 250x200 in-feed card
    if (w <= 400 && h >= 200) return 'vertical';      // 300x250 medium rectangle
    if (format === 'fluid') return 'fluid';           // fluid full-width
    return null; // unknown — show any
  })();

  // Set clean default sizes based on format if width/height props are missing
  const { displayWidth, displayHeight } = useMemo(() => {
    if (width && height) {
      return { displayWidth: width, displayHeight: height };
    }
    const formatStyles: Record<string, { w: string; h: string }> = {
      horizontal: { w: '100%', h: '90px' },
      anchor: { w: '320px', h: '50px' },
      native: { w: '250px', h: '200px' },
      vertical: { w: '300px', h: '250px' },
      fluid: { w: '100%', h: '150px' },
    };
    const resolved = slotFormat ? formatStyles[slotFormat] : { w: '100%', h: '250px' };
    return {
      displayWidth: width || resolved.w,
      displayHeight: height || resolved.h,
    };
  }, [width, height, slotFormat]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const fetched = await fetchActiveSponsors();
      if (cancelled) return;
      
      // 1. Filter by ad_format if this slot has a known format
      let eligible = fetched;
      if (slotFormat) {
        const matching = fetched.filter((s: Sponsor) => s.ad_format === slotFormat);
        if (matching.length > 0) eligible = matching;
        // else fall back to all sponsors
      }
      
      // 2. Apply frequency gate per sponsor on mount (to avoid layout shifting on rotation)
      const activeForThisSlot = eligible.filter((s: Sponsor) => {
        const freq = s.frequency ?? 1;
        return Math.random() < (1 / freq);
      });
      
      setSponsors(activeForThisSlot);
      
      // 3. Set start index and visibility
      if (activeForThisSlot.length > 0) {
        const startIndex = slotIdRef.current % activeForThisSlot.length;
        setCurrentIndex(startIndex);
        setShouldShow(true);
      } else {
        setShouldShow(false);
      }
      
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [slotFormat]);

  // Rotation timer: cycle through sponsors every `duration_seconds`
  useEffect(() => {
    if (sponsors.length <= 1) return;
    const duration = (sponsors[currentIndex]?.duration_seconds ?? 10) * 1000;
    cycleRef.current = setTimeout(() => {
      const nextIndex = (currentIndex + 1) % sponsors.length;
      setCurrentIndex(nextIndex);
    }, duration);
    return () => {
      if (cycleRef.current) clearTimeout(cycleRef.current);
    };
  }, [sponsors, currentIndex]);

  const currentSponsor = sponsors.length > 0 ? sponsors[currentIndex % sponsors.length] : null;

  // Show placeholder while loading, if no sponsors, or if frequency gate says no
  if (loading || sponsors.length === 0 || !shouldShow || !currentSponsor) {
    return (
      <div 
        className={`ad-placeholder ${className}`} 
        style={{ width: displayWidth, height: displayHeight }}
        aria-label="Advertisement"
      >
        <span className="mb-1 font-semibold">Advertisement</span>
        <span className="text-[10px] opacity-70">
          {width && height ? `${width} x ${height}` : format}
        </span>
      </div>
    );
  }

  // Render active sponsor ad
  const container = (
    <div
      className={`relative overflow-hidden bg-white ${className}`}
      style={{ width: displayWidth, height: displayHeight }}
      aria-label={`Advertisement: ${currentSponsor.name}`}
    >
      {currentSponsor.image_url ? (
        <img
          src={currentSponsor.image_url}
          alt={currentSponsor.name}
          className="w-full h-full object-contain p-1"
          loading="lazy"
          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="font-bold text-gray-700 text-sm text-center px-2">
            {currentSponsor.name}
          </span>
        </div>
      )}
      {/* Sponsor label */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/50 to-transparent px-2 py-1">
        <span className="text-[10px] text-white/80 font-semibold">
          Sponsored by {currentSponsor.name}
        </span>
      </div>
    </div>
  );

  // Wrap in link if target_url exists
  if (currentSponsor.target_url) {
    return (
      <a
        href={currentSponsor.target_url}
        target="_blank"
        rel="noopener noreferrer"
        className="block no-underline"
      >
        {container}
      </a>
    );
  }

  return container;
};


// Site-wide fallback OG image (shown when an article has no cover image)
const DEFAULT_OG_IMAGE = 'https://lensainsignia.com/og-default.png';

// SEO Component
const SEO = ({ title, description, url, imageUrl, type = 'website', author, datePublished, dateModified, section, schemaMarkup, noindex }: { title: string, description: string, url?: string, imageUrl?: string, type?: string, author?: string, datePublished?: string, dateModified?: string, section?: string, schemaMarkup?: object | object[], noindex?: boolean }) => {
  const siteTitle = 'Lensa Insignia';
  const fullTitle = title === siteTitle ? title : `${title} | ${siteTitle}`;
  const { pathname } = useLocation();

  const canonicalUrl = url
    ? (() => { try { const u = new URL(url); return u.origin + u.pathname; } catch { return url; } })()
    : getCurrentUrl(pathname);

  const ogImage = imageUrl || DEFAULT_OG_IMAGE;
  // 404 / removed-content pages must not be indexed — otherwise Google keeps the
  // URL in its index (it ranks for the old title) even though the page is gone.
  const robotsContent = noindex
    ? 'noindex, follow'
    : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

  return (
    <Helmet>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <meta name="robots" content={robotsContent} />
      <link rel="canonical" href={canonicalUrl} />

      {/* Open Graph */}
      <meta property="og:site_name" content="Lensa Insignia" />
      <meta property="fb:app_id" content="966242223397117" />
      <meta property="og:image:type" content="image/jpeg" />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={type} />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:image" content={ogImage} />
      <meta property="og:image:secure_url" content={ogImage} />
      <meta property="og:image:alt" content={fullTitle} />

      {type === 'article' && author && <meta property="article:author" content={author} />}
      {type === 'article' && datePublished && <meta property="article:published_time" content={datePublished} />}
      {type === 'article' && dateModified && <meta property="article:modified_time" content={dateModified} />}
      {type === 'article' && section && <meta property="article:section" content={section} />}

      {/* Twitter Card */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:site" content="@lensainsignia" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={ogImage} />

      {schemaMarkup && (
        Array.isArray(schemaMarkup) ? (
          schemaMarkup.map((s, idx) => (
            <script key={idx} type="application/ld+json">
              {JSON.stringify(s)}
            </script>
          ))
        ) : (
          <script type="application/ld+json">
            {JSON.stringify(schemaMarkup)}
          </script>
        )
      )}
    </Helmet>
  );
};

// Scroll to top on route change — client-only, no-op on SSR
const ScrollToTop = () => {
  const location = useLocation();
  useEffect(() => {
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, [location.pathname, location.search]);
  return null;
};

const Header = () => {
  const { user, role, logout } = useAuth();
  // Compute the date string lazily on the client only to avoid SSR/client mismatch.
  // On the first render (which matches the SSR output) we use an empty string;
  // after mount we update to the real formatted date string.
  const [date, setDate] = useState('');
  useEffect(() => {
    setDate(new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }));
  }, []);
  const [isVisible, setIsVisible] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentCategory = searchParams.get('category');

  useEffect(() => {
    let lastScrollY = window.scrollY;
    
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      if (currentScrollY > lastScrollY && currentScrollY > 100) {
        setIsVisible(false);
        setIsMenuOpen(false); 
        setIsSearchOpen(false);
      } else if (currentScrollY < lastScrollY) {
        setIsVisible(true);
      }
      lastScrollY = currentScrollY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const queryStr = searchQuery.trim();
    if (queryStr) {
      navigate(`/?q=${encodeURIComponent(queryStr)}`);
      setIsSearchOpen(false);
      setSearchQuery('');
    }
  };
  
  // Dark mode
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
      setIsDark(true);
    }
  }, []);
  const toggleDarkMode = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
  };

  return (
    <>
      <header className={`w-full bg-paper border-b border-border sticky top-0 z-50 transition-transform duration-500 ease-in-out ${isVisible ? 'translate-y-0' : '-translate-y-full'}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-10 flex items-center justify-between text-xs font-medium text-ink-light uppercase tracking-wider">
          <div className="flex items-center space-x-4">
            <span>{date}</span>
            <span className="hidden sm:inline-block">Edition: U.S.</span>
          </div>
          <div className="flex items-center space-x-4">
            {user ? (
              <div className="flex items-center space-x-4">
                <span className="hidden sm:inline-block">Hi, {user.email?.split('@')[0]}</span>
                {(role === 'admin' || role === 'dev' || role === 'poster') && (
                  <Link to="/dashboard" className="text-accent font-bold hover:underline">
                    Dashboard
                  </Link>
                )}
                <Link to="/profile" className="text-accent font-bold hover:underline">
                    My Profile
                  </Link>
                <button type="button" 
                  onClick={logout} 
                  className="hover:text-ink transition-colors font-bold lowercase flex items-center gap-1"
                >
                  <LogOut size={12} /> Logout
                </button>
              </div>
            ) : (
              <div className="flex items-center space-x-3">
                <Link to="/login" className="hover:text-ink transition-colors">Sign In</Link>
                <Link to="/register" className="hover:text-ink transition-colors font-bold bg-ink text-paper px-3 py-1 text-xs uppercase tracking-wider hover:bg-ink-light">Register</Link>
              </div>
            )}
            <button type="button"
              onClick={toggleDarkMode}
              className="p-1.5 rounded-full hover:bg-gray-100 transition-colors"
              aria-label="Toggle dark mode"
            >
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            {user && (
              <Link to="/saved" className="p-1.5 rounded-full hover:bg-gray-100 transition-colors" aria-label="Saved articles">
                <Bookmark size={14} />
              </Link>
            )}
            <Link to="/pricelist" className="hover:text-ink transition-colors">Pricelist Publikasi</Link>
          </div>
        </div>
        
        <div className="editorial-divider"></div>
        
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex items-center justify-between relative">
          <div className="flex items-center space-x-6">
            <button type="button" 
              onClick={() => { setIsMenuOpen(!isMenuOpen); setIsSearchOpen(false); }}
              className="p-2 -ml-2 hover:bg-gray-100 rounded-full transition-colors" 
              aria-label="Menu"
            >
              {isMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
            <button type="button" 
              onClick={() => { setIsSearchOpen(!isSearchOpen); setIsMenuOpen(false); }}
              className="p-2 hover:bg-gray-100 rounded-full transition-colors hidden sm:block" 
              aria-label="Search"
            >
              {isSearchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
            </button>
          </div>
          
          <div className="flex-1 flex justify-center">
            <Link to="/" onClick={() => { setIsMenuOpen(false); setIsSearchOpen(false); }}>
              <h1 className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight text-center cursor-pointer">
                Lensa Insignia
              </h1>
            </Link>
          </div>
          
          <div className="flex items-center space-x-4 w-10 sm:w-20">
          </div>

          {isSearchOpen && (
            <div className="absolute top-full left-0 w-full bg-paper border-b border-border p-4 shadow-lg z-50">
              <form onSubmit={handleSearch} className="max-w-2xl mx-auto flex items-center">
                <Search className="w-5 h-5 text-ink-light mr-3" />
                <input 
                  type="text" 
                  autoFocus
                  placeholder="Search articles, topics, or authors..." 
                  className="flex-1 bg-transparent text-lg focus:outline-none placeholder-gray-400"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <button type="submit" className="bg-ink text-paper px-4 py-2 text-sm font-bold uppercase tracking-wider hover:bg-ink-light transition-colors">
                  Search
                </button>
              </form>
            </div>
          )}
        </div>
        
        <div className="editorial-divider-double"></div>
        
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-12 flex items-center justify-center space-x-6 sm:space-x-8 overflow-x-auto whitespace-nowrap text-sm font-semibold">
          <Link 
            to="/" 
            className={`hover:text-accent transition-colors ${!currentCategory && !searchParams.get('q') ? 'text-accent border-b-2 border-accent' : ''}`}
          >
            Top Stories
          </Link>
          {CATEGORIES.map((item) => (
            <Link 
              key={item} 
              to={`/category/${item.toLowerCase()}`} 
              className={`hover:text-accent transition-colors ${currentCategory === item.toLowerCase() ? 'text-accent border-b-2 border-accent' : ''}`}
            >
              {item}
            </Link>
          ))}
        </nav>
        <div className="editorial-divider"></div>
      </header>

      {isMenuOpen && (
        <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setIsMenuOpen(false)}>
          <div 
            className="absolute top-0 left-0 w-64 h-full bg-paper shadow-2xl flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 border-b border-border flex justify-between items-center">
              <span className="font-serif font-bold text-xl">Menu</span>
              <button type="button" onClick={() => setIsMenuOpen(false)}><X className="w-6 h-6" /></button>
            </div>
            <div className="p-4 border-b border-border">
              <form onSubmit={handleSearch} className="flex items-center bg-gray-100 p-2 rounded-sm">
                <Search className="w-4 h-4 text-ink-light mr-2" />
                <input 
                  type="text" 
                  placeholder="Search..." 
                  className="bg-transparent flex-1 focus:outline-none text-sm"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </form>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
              <Link to="/" onClick={() => setIsMenuOpen(false)} className="font-bold hover:text-accent">Top Stories</Link>
              {CATEGORIES.map(cat => (
                <Link 
                  key={cat} 
                  to={`/category/${cat.toLowerCase()}`} 
                  onClick={() => setIsMenuOpen(false)}
                  className="font-bold hover:text-accent"
                >
                  {cat}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const Footer = () => {
  return (
    <footer className="bg-ink text-paper py-12 mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="col-span-1 md:col-span-1">
            <h2 className="text-2xl font-bold mb-4">Lensa Insignia</h2>
            <p className="text-sm text-gray-400 mb-4">
              Lensa Insignia adalah media berita daring yang menyajikan informasi aktual dan edukatif mengenai berbagai isu sosial, pendidikan, pemerintahan, dan kemasyarakatan. Media ini berupaya menghadirkan berita yang informatif, akurat, dan mudah diakses oleh masyarakat.
            </p>
          </div>
          
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider mb-4 text-gray-300">Sections</h3>
            <ul className="space-y-2 text-sm text-gray-400">
              <li><Link to="/category/world" className="hover:text-white transition-colors">World News</Link></li>
              <li><Link to="/category/politics" className="hover:text-white transition-colors">Politics</Link></li>
              <li><Link to="/category/business" className="hover:text-white transition-colors">Business & Tech</Link></li>
              <li><Link to="/category/science" className="hover:text-white transition-colors">Science & Health</Link></li>
            </ul>
          </div>
          
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider mb-4 text-gray-300">Tentang Kami</h3>
            <ul className="space-y-2 text-sm text-gray-400">
              <li><Link to="/about" className="hover:text-white transition-colors">Sejarah Redaksi</Link></li>
              <li><Link to="/redaksi" className="hover:text-white transition-colors">Struktur Redaksi</Link></li>
              <li><Link to="/ethics" className="hover:text-white transition-colors">Kode Etik Jurnalis</Link></li>
              <li><Link to="/contact" className="hover:text-white transition-colors">Hubungi Kami</Link></li>
            </ul>
          </div>
          
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider mb-4 text-gray-300">Kebijakan Redaksi</h3>
            <ul className="space-y-2 text-sm text-gray-400">
              <li><Link to="/terms" className="hover:text-white transition-colors">Ketentuan Redaksi</Link></li>
              <li><Link to="/privacy" className="hover:text-white transition-colors">Kebijakan Privasi</Link></li>
              <li><Link to="/cookies" className="hover:text-white transition-colors">Ketentuan Pengguna</Link></li>
              <li><Link to="/accessibility" className="hover:text-white transition-colors">Aksesibilitas</Link></li>
            </ul>
          </div>
        </div>
        
        <div className="mt-12 pt-8 border-t border-gray-800 flex flex-col md:flex-row items-center justify-between text-xs text-gray-500">
          <p>&copy; {new Date().getFullYear()} Lensa Insignia Media Group. All rights reserved.</p>
          <div className="mt-4 md:mt-0 flex space-x-4">
            <a href="#" className="hover:text-white transition-colors">Twitter</a>
            <a href="#" className="hover:text-white transition-colors">LinkedIn</a>
            <a href="#" className="hover:text-white transition-colors">Facebook</a>
          </div>
        </div>
      </div>
    </footer>
  );
};

const Sidebar = () => {
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [email, setEmail] = useState('');
  const { articles } = useArticles();

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    if (email) {
      setIsSubscribed(true);
      setEmail('');
      setTimeout(() => setIsSubscribed(false), 5000);
    }
  };

  return (
    <aside className="lg:col-span-4 xl:col-span-3 flex flex-col gap-8">
      {/* Top sidebar ad */}
      <div className="flex flex-col items-center">
        <span className="text-[9px] uppercase tracking-widest text-gray-400 mb-1">Advertisement</span>
        <AdSlot width="300px" height="250px" />
      </div>
      
      <div className="bg-gray-50 p-6 border border-border">
        <h3 className="text-lg font-bold uppercase tracking-wider mb-4 flex items-center">
          <span className="w-2 h-2 bg-accent rounded-full mr-2"></span>
          Trending Now
        </h3>
        <div className="editorial-divider mb-4"></div>
        <ul className="space-y-4">
          {articles.slice(0, 5).map((article, index) => (
            <li key={article.id} className="group cursor-pointer">
              <Link to={articleUrl(article)} className="flex items-start">
                <span className="text-2xl font-serif font-bold text-gray-300 mr-4 leading-none">
                  {index + 1}
                </span>
                <h4 className="text-sm font-semibold group-hover:text-accent transition-colors leading-snug">
                  {article.title}
                </h4>
              </Link>
              {index < 4 && (
                <div className="editorial-divider mt-4"></div>
              )}
            </li>
          ))}
        </ul>
      </div>
      
      <div className="bg-ink text-paper p-6 text-center transition-all duration-300">
        {isSubscribed ? (
          <div className="py-8 flex flex-col items-center animate-in fade-in zoom-in duration-300">
            <CheckCircle2 className="w-12 h-12 text-green-400 mb-4" />
            <h3 className="text-xl font-serif font-bold mb-2">You're Subscribed!</h3>
            <p className="text-sm text-gray-400">Thank you for joining The Morning Briefing.</p>
          </div>
        ) : (
          <div className="animate-in fade-in duration-300">
            <Mail className="w-8 h-8 mx-auto mb-4 text-gray-400" />
            <h3 className="text-xl font-serif font-bold mb-2">The Morning Briefing</h3>
            <p className="text-sm text-gray-400 mb-6">Start your day with the stories you need to know.</p>
            <form className="flex flex-col gap-3" onSubmit={handleSubscribe}>
              <input 
                type="email" 
                placeholder="Your email address" 
                className="px-4 py-2 text-sm text-ink bg-white focus:outline-none focus:ring-2 focus:ring-accent"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button 
                type="submit"
                className="bg-accent hover:bg-red-800 text-white font-bold py-2 px-4 text-sm uppercase tracking-wider transition-colors"
              >
                Sign Up
              </button>
            </form>
          </div>
        )}
      </div>
      
      {/* Sticky sidebar ad — stays visible while scrolling */}
      <div className="sticky top-28 flex flex-col items-center">
        <span className="text-[9px] uppercase tracking-widest text-gray-400 mb-1">Advertisement</span>
        <AdSlot width="300px" height="250px" />
      </div>
    </aside>
  );
};

const HomePage = () => {
  const [searchParams] = useSearchParams();
  const category = searchParams.get('category');
  const query = searchParams.get('q');
  const { articles } = useArticles();
  const { user } = useAuth();
  const { toggleBookmark, isBookmarked } = useBookmarks();

  // Server-side search results. The initialArticles payload only carries the newest
  // few articles, so filtering `articles` locally could never find older ones.
  // When there is a query we ask /api/search and fall back to local filtering if
  // the request fails, so the page still works if the endpoint is unavailable.
  const [searchResults, setSearchResults] = useState<any[] | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);

  useEffect(() => {
    const q = (query || '').trim();
    if (!q) {
      setSearchResults(null);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    setSearchLoading(true);

    fetch(`/api/search?q=${encodeURIComponent(q)}&limit=60`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        if (cancelled) return;
        setSearchResults(Array.isArray(data.articles) ? data.articles : []);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[search] Falling back to client-side filtering:', err.message);
        setSearchResults(null); // null → use local filter below
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false);
      });

    return () => { cancelled = true; };
  }, [query]);

  const filteredArticles = useMemo(() => {
    // Search results from the API take precedence when a query is active.
    if (query && searchResults !== null) {
      return searchResults;
    }

    let result = articles;

    if (category) {
      result = result.filter(a => a.category === category);
    }

    if (query) {
      const q = query.toLowerCase().trim();
      const keywords = q.split(/\s+/).filter(Boolean);
      
      const scoredResults = result.map(a => {
        let score = 0;
        const titleCat = `${a.title} ${a.category} ${a.author}`.toLowerCase();
        const contentFallback = a.contentStr || (a.contentArr ? a.contentArr.join(' ') : (a.content ? a.content.join(' ') : ''));
        const fullText = `${a.title} ${a.subtitle} ${a.excerpt} ${a.category} ${a.author} ${contentFallback}`.toLowerCase();
        
        // Exact full phrase match (highest priority)
        if (titleCat.includes(q)) score += 50;
        if (fullText.includes(q)) score += 20;

        // Score based on individual keyword matches
        keywords.forEach(kw => {
          if (titleCat.includes(kw)) score += 10;
          else if (fullText.includes(kw)) score += 2;
        });

        return { article: a, score };
      });

      // Return articles with a score > 0, ordered by highest score first
      result = scoredResults
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .map(item => item.article);
    }
    
    return result;
  }, [articles, category, query, searchResults]);

  // If filtering, we just show a grid of results. Otherwise, show the complex layout.
  const isFiltering = category || query;

  let seoTitle = 'Berita Terkini Indonesia dan Dunia';
  if (query) seoTitle = `Hasil Pencarian "${query}"`;
  else if (category) seoTitle = `Berita ${category} Terbaru`;

  let seoDescription = 'Lensa Insignia menyajikan berita terkini Indonesia dan dunia: politik, ekonomi, teknologi, sains, kesehatan, olahraga, dan seni. Akurat, berimbang, terverifikasi.';
  if (category) seoDescription = `Berita ${category} terbaru dari Lensa Insignia — liputan akurat dan berimbang dari dalam dan luar negeri.`;

  const organizationSchema = {
    "@context": "https://schema.org",
    "@type": "NewsMediaOrganization",
    "@id": `${getOrigin()}/#organization`,
    "name": "Lensa Insignia",
    "alternateName": "Lensa Insignia Media Group",
    "url": getOrigin(),
    "logo": {
      "@type": "ImageObject",
      "url": `${getOrigin()}/favicon.svg`,
      "width": 64,
      "height": 64
    },
    "image": `${getOrigin()}/og-default.png`,
    "description": seoDescription,
    "inLanguage": "id",
    "publishingPrinciples": `${getOrigin()}/ethics`,
    "masthead": `${getOrigin()}/redaksi`,
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "editorial",
      "url": `${getOrigin()}/contact`
    }
  };

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${getOrigin()}/#website`,
    "name": "Lensa Insignia",
    "url": getOrigin(),
    "inLanguage": "id",
    "publisher": { "@id": `${getOrigin()}/#organization` },
    "potentialAction": {
      "@type": "SearchAction",
      "target": {
        "@type": "EntryPoint",
        "urlTemplate": `${getOrigin()}/?q={search_term_string}`
      },
      "query-input": "required name=search_term_string"
    }
  };

  return (
    <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      <SEO title={seoTitle} description={seoDescription} schemaMarkup={!isFiltering ? [organizationSchema, websiteSchema] : undefined} />
      
      {isFiltering && (
        <div className="mb-8">
          <h2 className="text-3xl font-serif font-bold mb-2">
            {query ? `Search Results for "${query}"` : `${category} News`}
          </h2>
          <p className="text-ink-light">
            {searchLoading && query ? 'Searching…' : `Found ${filteredArticles.length} articles`}
          </p>
          <div className="editorial-divider-thick mt-4"></div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 xl:col-span-9 flex flex-col gap-8">
          
          {searchLoading && query && filteredArticles.length === 0 ? (
            <div className="py-12 text-center">
              <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-black mx-auto"></div>
              <p className="text-ink-light mt-4">Searching articles…</p>
            </div>
          ) : filteredArticles.length === 0 ? (
            <div className="py-12 text-center">
              <h3 className="text-2xl font-serif font-bold mb-2">No articles found</h3>
              <p className="text-ink-light">Try adjusting your search or category filter.</p>
              <Link to="/" className="inline-block mt-6 px-6 py-2 bg-ink text-paper font-bold uppercase tracking-wider text-sm hover:bg-ink-light transition-colors">
                Return to Top Stories
              </Link>
            </div>
          ) : isFiltering ? (
            // Filtered Grid View
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {filteredArticles.map((article) => (
                <Link key={article.id} to={articleUrl(article)} className="group cursor-pointer block">
                  <article className="flex flex-col h-full">
                    <div className="overflow-hidden mb-3 rounded-sm">
                      {article.imageUrl ? (
                        <img 
                          src={article.imageUrl} 
                          alt={article.title}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-[200px] object-cover transform group-hover:scale-105 transition-transform duration-500 bg-gray-100"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                    </div>
                    <div className="text-xs font-bold text-accent uppercase tracking-wider mb-2">
                      {article.category}
                    </div>
                    <h3 className="text-xl font-bold mb-2 group-hover:text-accent transition-colors leading-snug">
                      {article.title}
                    </h3>
                    <p className="text-sm text-ink-light mb-4 line-clamp-2">{article.excerpt}</p>
                    <div className="mt-auto flex items-center justify-between text-xs font-semibold text-gray-500 uppercase tracking-wider pt-2 border-t border-border">
                      <span>{article.time}</span>
                      {user && (
                        <button type="button"
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleBookmark(article.id); }}
                          className={`p-1 rounded transition-colors ${isBookmarked(article.id) ? 'text-accent' : 'text-gray-400 hover:text-gray-600'}`}
                          aria-label="Bookmark"
                        >
                          {isBookmarked(article.id) ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                        </button>
                      )}
                    </div>
                  </article>
                </Link>
              ))}
            </div>
          ) : (
            // Default Complex Layout
            <>
              {filteredArticles.length > 0 && (() => {
                const hero = filteredArticles[0];
                return (
                  <Link to={articleUrl(hero)} className="group cursor-pointer block mb-8">
                    <article className="relative overflow-hidden rounded-sm">
                      {hero.imageUrl ? (
                        <img
                          src={hero.imageUrl}
                          alt={hero.title}
                          loading="eager"
                          decoding="async"
                          width="1200"
                          height="600"
                          className="w-full h-[320px] sm:h-[420px] object-cover transform group-hover:scale-105 transition-transform duration-700 bg-gray-100"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-[320px] sm:h-[420px]" style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 50%, #1a1a1a 100%)' }} />
                      )}
                      {/* Overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
                      <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-8">
                        <div className="text-xs font-bold uppercase tracking-wider mb-3 px-2 py-1 bg-accent text-white inline-block">
                          {hero.category}
                        </div>
                        <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-white mb-3 leading-tight group-hover:text-accent transition-colors" style={{ textShadow: '0 2px 8px rgba(0,0,0,0.3)' }}>
                          {hero.title}
                        </h2>
                        <p className="text-white/80 text-sm sm:text-base mb-3 line-clamp-2 max-w-2xl">
                          {hero.excerpt}
                        </p>
                        <div className="flex items-center text-xs font-semibold text-white/60 uppercase tracking-wider">
                          <span className="text-white/90">{hero.author}</span>
                          <span className="mx-2">•</span>
                          <span>{hero.time}</span>
                        </div>
                      </div>
                    </article>
                  </Link>
                );
              })()}

              {/* 2-column feature row */}
              {filteredArticles.length > 1 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6 pb-6 border-b-2 border-ink">
                  {filteredArticles.slice(1, 3).map((article) => {
                    return (
                      <Link key={article.id} to={articleUrl(article)} className="group cursor-pointer block">
                        <article className="flex flex-col h-full">
                          <div className="overflow-hidden mb-3 rounded-sm relative">
                            {article.imageUrl ? (
                              <img
                                src={article.imageUrl}
                                alt={article.title}
                                loading="lazy"
                                decoding="async"
                                width="600"
                                height="400"
                                className="w-full h-[200px] object-cover transform group-hover:scale-105 transition-transform duration-500 bg-gray-100"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-full h-[200px] flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 50%, #1a1a1a 100%)' }}>
                                <span className="text-4xl" style={{ color: 'rgba(255,255,255,0.08)' }}>{article.category}</span>
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold text-accent uppercase tracking-wider mb-2">
                            {article.category}
                          </div>
                          <h3 className="text-xl font-bold mb-2 group-hover:text-accent transition-colors leading-snug">
                            {article.title}
                          </h3>
                          <p className="text-sm text-ink-light line-clamp-2 mb-2">{article.excerpt}</p>
                          <div className="mt-auto text-xs font-semibold text-gray-500 uppercase tracking-wider pt-2">
                            {article.author} · {article.time}
                          </div>
                        </article>
                      </Link>
                    );
                  })}
                </div>
              )}

              {/* 3-column grid for remaining articles */}
              {filteredArticles.length > 3 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                  {filteredArticles.slice(3, 9).map((article) => {
                    return (
                      <Link key={article.id} to={articleUrl(article)} className="group cursor-pointer block">
                        <article className="flex flex-col h-full">
                          <div className="overflow-hidden mb-3 rounded-sm">
                            {article.imageUrl ? (
                              <img
                                src={article.imageUrl}
                                alt={article.title}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-[160px] object-cover transform group-hover:scale-105 transition-transform duration-500 bg-gray-100"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-full h-[160px] flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 50%, #1a1a1a 100%)' }}>
                                <span className="text-3xl font-serif" style={{ color: 'rgba(255,255,255,0.08)' }}>{article.category}</span>
                              </div>
                            )}
                          </div>
                          <div className="text-[11px] font-bold text-accent uppercase tracking-wider mb-1">
                            {article.category}
                          </div>
                          <h3 className="text-base font-bold mb-1 group-hover:text-accent transition-colors leading-snug line-clamp-3">
                            {article.title}
                          </h3>
                          <div className="mt-auto text-[11px] font-semibold text-gray-400 uppercase tracking-wider pt-2">
                            {article.author} · {article.time}
                          </div>
                        </article>
                      </Link>
                    );
                  })}
                </div>
              )}
            </>
          )}
          
          {/* Removed all ad slots for cleaner look */}
        </div>
        
        <Sidebar />
      </div>

      {/* Bottom anchor ad — mobile only, fixed at bottom */}
      <div className="fixed bottom-0 left-0 right-0 z-40 flex md:hidden flex-col items-center bg-white/95 backdrop-blur-sm border-t border-gray-200 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] py-2 px-4">
        <div className="flex items-center justify-between w-full max-w-sm">
          <span className="text-[8px] uppercase tracking-widest text-gray-400">Ad</span>
        </div>
        <AdSlot width="320px" height="50px" className="mt-1" />
      </div>
    </main>
  );
};

const ArticlePage = () => {
  const { id } = useParams();
  const [copied, setCopied] = useState(false);
  const { articles, loading } = useArticles();
  const { user } = useAuth();
  const { toggleBookmark, isBookmarked } = useBookmarks();
  
  const [colorMode, setColorMode] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const checkTheme = () => {
      const isDarkTheme = document.documentElement.classList.contains('dark');
      setColorMode(isDarkTheme ? 'dark' : 'light');
    };
    checkTheme();

    const observer = new MutationObserver(checkTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => observer.disconnect();
  }, []);
  
  const article = articles.find(a => a.slug === id || a.id === id);

  const relatedArticles = useMemo(() => {
    if (!article) return [];
    
    // First, find articles in the same category
    let related = articles.filter(a => a.id !== article.id && a.category === article.category);
    
    // If we have fewer than 2 related articles, fill in with the most recent articles
    if (related.length < 2) {
      const otherArticles = articles.filter(a => a.id !== article.id && a.category !== article.category);
      related = [...related, ...otherArticles].slice(0, 2);
    } else {
      related = related.slice(0, 2);
    }
    
    return related;
  }, [article, articles]);

  if (loading) {
    return (
      <main className="flex-1 max-w-7xl mx-auto px-4 py-20 text-center w-full flex flex-col items-center justify-center min-h-[50vh]">
        <SEO title="Loading article..." description="Loading article..." />
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-accent mb-4"></div>
        <p className="text-ink-light">Loading article...</p>
      </main>
    );
  }

  if (!article) {
    return (
      <main className="flex-1 max-w-7xl mx-auto px-4 py-20 text-center w-full">
        <SEO title="Article Not Found" description="The requested article does not exist or has been removed." noindex />
        <h1 className="text-4xl font-serif font-bold mb-4">Article Not Found</h1>
        <p className="text-ink-light mb-8">The article you are looking for does not exist or has been removed.</p>
        <Link to="/" className="px-6 py-3 bg-ink text-paper font-bold uppercase tracking-wider text-sm hover:bg-ink-light transition-colors">
          Return Home
        </Link>
      </main>
    );
  }

  const handleShare = (platform: string) => {
    const currentUrl = typeof window !== 'undefined' ? window.location.href : getCurrentUrl(article ? articleUrl(article) : '');
    const url = encodeURIComponent(currentUrl);
    const title = encodeURIComponent(article.title);
    const excerpt = encodeURIComponent(article.excerpt);
    
    let shareUrl = '';
    
    if (platform === 'twitter') {
      shareUrl = `https://twitter.com/intent/tweet?url=${url}&text=${title}&via=lensainsignia`;
    } else if (platform === 'facebook') {
      shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${url}`;
    } else if (platform === 'linkedin') {
      shareUrl = `https://www.linkedin.com/shareArticle?mini=true&url=${url}&title=${title}&summary=${excerpt}&source=LensaInsignia`;
    } else if (platform === 'copy') {
      if (typeof navigator !== 'undefined') {
        navigator.clipboard.writeText(currentUrl);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }
    
    if (shareUrl) {
      window.open(shareUrl, 'share-dialog', 'width=600,height=400,menubar=no,toolbar=no,resizable=yes,scrollbars=yes');
    }
  };

  const newsArticleSchema = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    "headline": article.title,
    "image": article.imageUrl ? [getAbsoluteImageUrl(article.imageUrl, article.slug || article.id) + '?v=2'] : [`${getOrigin()}/og/${article.slug || article.id}.png`],
    "datePublished": article.createdAt ? new Date(article.createdAt).toISOString() : '',
    "dateModified": article.updatedAt ? new Date(article.updatedAt).toISOString() : (article.createdAt ? new Date(article.createdAt).toISOString() : ''),
    "author": [{
      "@type": "Person",
      "name": article.author,
      "jobTitle": article.role
    }],
    "publisher": {
      "@type": "NewsMediaOrganization",
      "name": "Lensa Insignia",
      "url": getOrigin(),
      "logo": {
        "@type": "ImageObject",
        "url": `${getOrigin()}/favicon.svg`,
        "width": 64,
        "height": 64
      }
    },
    "description": getFirstParagraph(article) || article.excerpt || article.subtitle || article.title,
    "articleSection": article.category,
    "inLanguage": "id",
    "isAccessibleForFree": true,
    "url": `${getOrigin()}/article/${article.slug || article.id}`,
    "speakable": {
      "@type": "SpeakableSpecification",
      "cssSelector": ["h1", "article p"]
    },
    "mainEntityOfPage": {
      "@type": "WebPage",
      "@id": `${getOrigin()}/article/${article.slug || article.id}`
    }
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": getOrigin()
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": article.category,
        "item": `${getOrigin()}/category/${article.category.toLowerCase()}`
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": article.title,
        "item": `${getOrigin()}/article/${article.id}`
      }
    ]
  };

  return (
    <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      <SEO 
        title={article.title} 
        description={getFirstParagraph(article) || article.excerpt || article.subtitle || article.title}
        type="article"
        url={`${getOrigin()}/article/${article.slug || article.id}`}
        imageUrl={getAbsoluteImageUrl(article.imageUrl, article.slug || article.id)}
        author={article.author}
        datePublished={article.createdAt ? new Date(article.createdAt).toISOString() : undefined}
        dateModified={article.updatedAt ? new Date(article.updatedAt).toISOString() : undefined}
        section={article.category}
        schemaMarkup={[newsArticleSchema, breadcrumbSchema]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 xl:col-span-9 flex flex-col">
          <Breadcrumb 
            items={[
              { label: article.category, url: `/category/${article.category.toLowerCase()}` },
              { label: article.title }
            ]} 
            className="mb-4"
          />

          <header className="mb-6 sm:mb-8">
            <Link to={`/?category=${article.category}`} className="text-accent font-bold uppercase tracking-wider text-xs sm:text-sm mb-3 sm:mb-4 inline-block hover:underline">
              {article.category}
            </Link>
            <h1 className="text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-black tracking-tight mb-3 sm:mb-6 leading-tight">
              {article.title}
            </h1>
            {article.subtitle && (
              <p className="text-base sm:text-xl text-ink-light mb-4 sm:mb-6 font-serif italic">
                {article.subtitle}
              </p>
            )}
            
            <div className="py-3 sm:py-4 border-y border-border space-y-3 sm:space-y-0">
              {/* Author row */}
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gray-200 rounded-full overflow-hidden flex-shrink-0">
                    <img src={`https://api.dicebear.com/7.x/notionists/svg?seed=${article.author}`} alt={article.author} loading="lazy" decoding="async" width="48" height="48" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <Link to={`/author/${encodeURIComponent(article.author)}`} className="font-bold text-sm sm:text-base text-ink hover:text-accent transition-colors">{article.author}</Link>
                    <div className="text-[10px] sm:text-xs text-ink-light">{article.role}</div>
                  </div>
                </div>
                <div className="text-xs sm:text-sm font-semibold text-ink-light uppercase tracking-wider">
                  {article.date}
                </div>
              </div>
              {/* Share row */}
              <div className="flex items-center justify-between sm:justify-end space-x-2">
                <div className="flex space-x-1.5 sm:space-x-2 relative text-ink">
                  <button type="button" onClick={() => handleShare('twitter')} className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gray-100 hover:bg-[#1DA1F2] hover:text-white transition-colors" aria-label="Share on Twitter"><Twitter className="w-3.5 h-3.5 sm:w-4 sm:h-4" /></button>
                  <button type="button" onClick={() => handleShare('facebook')} className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gray-100 hover:bg-[#4267B2] hover:text-white transition-colors" aria-label="Share on Facebook"><Facebook className="w-3.5 h-3.5 sm:w-4 sm:h-4" /></button>
                  <button type="button" onClick={() => handleShare('linkedin')} className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gray-100 hover:bg-[#0077B5] hover:text-white transition-colors" aria-label="Share on LinkedIn"><Linkedin className="w-3.5 h-3.5 sm:w-4 sm:h-4" /></button>
                  <button type="button" onClick={() => handleShare('copy')} className="flex items-center space-x-1.5 px-3 py-1 sm:px-4 sm:py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 transition-colors relative" aria-label="Copy Link">
                    <LinkIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    <span className="text-xs sm:text-sm font-semibold hidden sm:inline-block">Copy Link</span>
                    {copied && (
                      <span className="absolute -top-10 left-1/2 -translate-x-1/2 bg-ink text-paper text-xs px-3 py-1.5 rounded-sm whitespace-nowrap">
                        Link Copied!
                      </span>
                    )}
                  </button>
                  {user && (
                    <button type="button"
                      onClick={() => toggleBookmark(article.id)}
                      className={`flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full transition-colors ${isBookmarked(article.id) ? 'bg-accent text-white' : 'bg-gray-100 hover:bg-gray-200'}`}
                      aria-label={isBookmarked(article.id) ? 'Remove bookmark' : 'Bookmark article'}
                    >
                      {isBookmarked(article.id) ? <BookmarkCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Bookmark className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </header>

          <figure className="mb-10">
            {article.imageUrl ? (
              <img 
                src={article.imageUrl} 
                alt={article.title} 
                loading="eager" 
                decoding="async"
                className="w-full h-[300px] sm:h-[500px] object-cover rounded-sm bg-gray-100" 
              />
            ) : null}
          </figure>

          <div className="prose prose-lg max-w-none font-serif text-ink leading-relaxed" data-color-mode={colorMode}>

            {article.contentStr ? (
              <MarkdownRenderer source={article.contentStr} />
            ) : (
              // Fallback for old contentArr or mock data
              (() => {
                const paragraphs = article.contentArr || article.content || [];
                return (
                  <>
                    <p className="text-xl leading-relaxed mb-6">
                      {paragraphs[0] && (
                        <>
                          <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">{paragraphs[0].charAt(0)}</span>
                          {paragraphs[0].substring(1)}
                        </>
                      )}
                    </p>
                    
                    {paragraphs.slice(1).map((paragraph: string, idx: number) => (
                      <p key={idx} className="mb-6">{paragraph}</p>
                    ))}
                  </>
                );
              })()
            )}
          </div>



          {relatedArticles.length > 0 && (
            <div className="mt-8 pt-8 border-t-4 border-ink">
              <h3 className="text-2xl font-black font-serif uppercase tracking-wider mb-8 text-ink">Related Articles</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                {relatedArticles.map((related) => (
                  <Link key={related.id} to={articleUrl(related)} className="group block h-full flex flex-col">
                    <div className="overflow-hidden mb-4 rounded-sm border border-border">
                      {related.imageUrl ? (
                        <img 
                          src={related.imageUrl} 
                          alt={related.title}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-[220px] object-cover transform group-hover:scale-105 transition-transform duration-500 bg-gray-100"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                    </div>
                    <div className="text-xs font-bold text-accent uppercase tracking-wider mb-2">
                      {related.category}
                    </div>
                    <h4 className="text-xl font-bold group-hover:text-accent transition-colors leading-snug mb-3">
                      {related.title}
                    </h4>
                    <p className="text-sm text-ink-light line-clamp-2">
                      {related.excerpt}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Bottom ad slot */}
          <div className="w-full py-8 mt-8 border-t border-border flex justify-center">
            <AdSlot width="100%" height="150px" format="fluid" />
          </div>
        </div>

        <Sidebar />
      </div>
    </main>
  );
};

const StaticPage = ({ title }: { title: string }) => {
  const content: Record<string, { description: string; body: React.ReactNode }> = {
    "Sejarah Redaksi": {
      description: "Lensa Insignia merupakan media berita digital yang didirikan pada tahun 2026 sebagai wadah penyebaran informasi, edukasi, dan publikasi berbagai isu sosial, pendidikan, pemerintahan, serta kemasyarakatan.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">L</span>ensa Insignia merupakan media berita digital yang didirikan pada tahun 2026 sebagai wadah penyebaran informasi, edukasi, dan publikasi berbagai isu sosial, pendidikan, pemerintahan, serta kemasyarakatan. Kehadirannya dilatarbelakangi oleh kebutuhan akan media yang mampu menyajikan informasi secara cepat, akurat, dan berimbang di tengah perkembangan era digital. Sejak awal berdiri, Lensa Insignia berkomitmen menjadi sarana literasi publik dengan mengedepankan prinsip jurnalistik yang profesional, informatif, dan terpercaya.
          </p>
        </>
      )
    },
    "Struktur Redaksi": {
      description: "Membangun media berita yang adaptif dan tepercaya memerlukan fondasi kepemimpinan yang solid serta pembagian peran yang strategis.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">M</span>embangun media berita yang adaptif dan tepercaya memerlukan fondasi kepemimpinan yang solid serta pembagian peran yang strategis. Struktur organisasi kami dirancang secara ramping namun fungsional, memastikan setiap lini operasional bergerak cepat, efisien, dan profesional. Di bawah komando jurnalisme yang berintegritas, tim ini siap menyajikan informasi yang akurat sekaligus menjaga keberlanjutan bisnis media secara modern.
          </p>
          <div className="mt-8 border-t border-border pt-6 font-sans">
            <ol className="space-y-3 text-lg text-ink-light list-decimal pl-6">
              <li><strong>Pimpinan Redaksi :</strong> Muhammad Rifky Khorairoh</li>
              <li><strong>Kepala Reporter :</strong> Dhava Asmara Putra</li>
              <li><strong>Kepala Teknisi IT :</strong> I Made Dwi Sucaya Putra</li>
              <li><strong>Manajer Operasional :</strong> I Made Jaya Sedana</li>
              <li><strong>Manajer Public Relation :</strong> Putu Ari Wijaya Pratama</li>
            </ol>
          </div>
        </>
      )
    },
    "Kode Etik Jurnalis": {
      description: "Kode Etik Jurnalistik merupakan seperangkat norma, prinsip, dan kaidah etika profesi yang wajib dipatuhi oleh setiap wartawan dalam melaksanakan kegiatan jurnalistik.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">K</span>ode Etik Jurnalistik merupakan seperangkat norma, prinsip, dan kaidah etika profesi yang wajib dipatuhi oleh setiap wartawan dalam melaksanakan kegiatan jurnalistik. Kode etik ini berfungsi sebagai pedoman perilaku profesional guna menjamin pelaksanaan kemerdekaan pers yang bertanggung jawab sebagaimana diamanatkan dalam Undang-Undang Nomor 40 Tahun 1999 tentang Pers. Selain itu, kode etik menjadi instrumen pengendalian moral profesi untuk memastikan bahwa setiap produk jurnalistik disusun berdasarkan prinsip kebenaran, akurasi, independensi, dan kepentingan publik.
          </p>
          <p className="mb-6">
            Di Indonesia, Kode Etik Jurnalistik ditetapkan dan disepakati oleh organisasi-organisasi wartawan serta Dewan Pers pada tanggal 14 Maret 2006. Kode etik tersebut terdiri atas 11 pasal yang mengatur hak, kewajiban, larangan, serta tanggung jawab wartawan dalam proses pencarian, pengolahan, dan penyebarluasan informasi kepada masyarakat. Pengaturan tersebut mencakup kewajiban wartawan untuk bersikap independen, menghasilkan berita yang akurat dan berimbang, menempuh cara-cara profesional dalam memperoleh informasi, melakukan verifikasi fakta, menghormati asas praduga tak bersalah, melindungi identitas narasumber tertentu, serta memberikan hak jawab dan hak koreksi kepada pihak yang dirugikan oleh pemberitaan.
          </p>
          <p className="mb-6">
            Sebagai media berita digital Lensa Insignia menempatkan prinsip akurasi, verifikasi, keberimbangan, independensi, dan profesionalitas sebagai dasar dalam setiap proses peliputan, pengolahan, hingga publikasi informasi. Seluruh wartawan, kontributor, editor, dan pihak yang terlibat dalam kegiatan redaksional wajib menjunjung tinggi ketentuan Kode Etik Jurnalistik yang terdiri atas sebelas pasal, termasuk kewajiban menyajikan berita yang faktual dan berimbang, menghormati asas praduga tak bersalah, melindungi hak narasumber, menjaga kerahasiaan identitas yang dilindungi, serta memberikan hak jawab dan hak koreksi kepada pihak yang berkepentingan.
          </p>
        </>
      )
    },
    "Hubungi Kami": {
      description: "Hubungi redaksi Lensa Insignia untuk kerja sama media partner, publikasi, dan informasi lebih lanjut.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">L</span>ensa Insignia membuka kesempatan kerja sama sebagai Media Partner untuk berbagai kegiatan, seperti acara organisasi, komunitas, pageant, seminar, konferensi, kompetisi, kegiatan sosial, maupun event lainnya. Melalui kemitraan ini, Lensa Insignia siap mendukung publikasi dan penyebarluasan informasi kegiatan secara profesional guna meningkatkan jangkauan, eksposur, dan dampak positif bagi masyarakat. Untuk informasi lebih lanjut, silakan menghubungi redaksi Lensa Insignia melalui kontak resmi yang tersedia.
          </p>
          <div className="mt-8 border-t border-border pt-6 font-sans">
            <h2 className="text-2xl font-black mb-4">Kontak Redaksi</h2>
            <ul className="space-y-3 text-lg text-ink-light">
              <li><strong>Contact Person:</strong> 082284054989</li>
            </ul>
          </div>
        </>
      )
    },
    "Ketentuan Redaksi": {
      description: "Dalam rangka menjaga kualitas, akurasi, dan kredibilitas pemberitaan, Lensa Insignia menetapkan ketentuan redaksi sebagai pedoman...",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">D</span>alam rangka menjaga kualitas, akurasi, dan kredibilitas pemberitaan, Lensa Insignia menetapkan ketentuan redaksi sebagai pedoman dalam proses penerimaan, penyuntingan, dan publikasi karya jurnalistik maupun naskah publikasi dari berbagai pihak. Seluruh materi yang diterbitkan wajib mematuhi standar jurnalistik, ketentuan peraturan perundang-undangan yang berlaku, serta prinsip-prinsip etika pers yang berlaku di Indonesia.
          </p>
          <h2 className="text-2xl font-black mt-8 mb-3 font-sans">Ketentuan Redaksi:</h2>
          <ol className="space-y-3 mb-6 list-decimal pl-6 font-sans text-ink-light">
            <li>Naskah yang dikirimkan harus merupakan karya asli dan tidak mengandung unsur plagiarisme.</li>
            <li>Setiap informasi, data, dan kutipan yang disampaikan menjadi tanggung jawab penulis atau pengirim naskah.</li>
            <li>Naskah tidak boleh mengandung unsur fitnah, ujaran kebencian, diskriminasi, pornografi, perjudian, maupun pelanggaran hukum lainnya.</li>
            <li>Redaksi berhak melakukan penyuntingan terhadap naskah tanpa mengubah substansi pokok informasi.</li>
            <li>Redaksi berhak menolak, menunda, atau tidak menerbitkan naskah yang tidak sesuai dengan kebijakan editorial Lensa Insignia.</li>
            <li>Publikasi yang telah diterbitkan dapat diperbaiki atau dikoreksi apabila ditemukan kekeliruan data maupun informasi.</li>
            <li>Setiap bentuk kerja sama publikasi, peliputan, dan media partner harus melalui persetujuan redaksi.</li>
            <li>Narasumber dan kontributor wajib memberikan informasi yang benar, akurat, dan dapat dipertanggungjawabkan.</li>
            <li>Seluruh aktivitas jurnalistik Lensa Insignia berpedoman pada Kode Etik Jurnalistik dan peraturan pers yang berlaku.</li>
            <li>Keputusan redaksi terkait penerbitan dan pengelolaan konten bersifat final sesuai kebijakan editorial media.</li>
          </ol>
          <p className="mb-6 font-sans text-ink-light">Ketentuan ini disusun sebagai bentuk komitmen Lensa Insignia dalam menghadirkan informasi yang kredibel, berimbang, dan bertanggung jawab kepada publik.</p>
        </>
      )
    },
    "Kebijakan Privasi": {
      description: "Lensa Insignia berkomitmen untuk menjaga kerahasiaan dan keamanan data pribadi pengguna, narasumber, kontributor, serta mitra kerja.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">L</span>ensa Insignia berkomitmen untuk menjaga kerahasiaan dan keamanan data pribadi pengguna, narasumber, kontributor, serta mitra kerja. Setiap informasi yang diperoleh akan digunakan secara bertanggung jawab sesuai kebutuhan operasional media dan tidak akan disebarluaskan kepada pihak lain tanpa persetujuan yang bersangkutan, kecuali diwajibkan oleh ketentuan hukum yang berlaku. Dengan mengakses dan menggunakan layanan Lensa Insignia, pengguna dianggap telah memahami dan menyetujui kebijakan privasi yang diterapkan oleh redaksi.
          </p>
        </>
      )
    },
    "Ketentuan Pengguna": {
      description: "Dengan mengakses dan menggunakan platform Lensa Insignia, setiap pengguna dianggap telah memahami dan menyetujui seluruh ketentuan yang berlaku.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">D</span>engan mengakses dan menggunakan platform Lensa Insignia, setiap pengguna dianggap telah memahami dan menyetujui seluruh ketentuan yang berlaku. Pengguna wajib menggunakan layanan secara bertanggung jawab, tidak melanggar peraturan perundang-undangan, serta tidak menyebarkan informasi yang mengandung unsur hoaks, fitnah, ujaran kebencian, atau konten yang bertentangan dengan norma hukum and etika. Lensa Insignia berhak melakukan pembatasan, penghapusan, atau tindakan lainnya terhadap konten maupun aktivitas pengguna yang dinilai melanggar ketentuan yang berlaku.
          </p>
        </>
      )
    },
    "Aksesibilitas": {
      description: "Lensa Insignia berkomitmen untuk menyediakan akses informasi yang mudah, inklusif, dan dapat dijangkau oleh seluruh lapisan masyarakat.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">L</span>ensa Insignia berkomitmen untuk menyediakan akses informasi yang mudah, inklusif, dan dapat dijangkau oleh seluruh lapisan masyarakat. Melalui platform digital yang responsif dan mudah digunakan, Lensa Insignia berupaya memastikan setiap pengguna dapat mengakses berita, informasi, dan layanan media secara nyaman, cepat, dan tanpa hambatan.
          </p>
        </>
      )
    },
    "Newsletters": {
      description: "Subscribe to Lensa Insignia newsletters. Get the top headlines and breaking news delivered to your inbox.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-6">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">S</span>tay informed with Lensa Insignia newsletters. Choose the digest that fits your interests and have the most important stories delivered directly to your inbox.
          </p>
          <h2 className="text-2xl font-black mt-8 mb-3">The Morning Briefing</h2>
          <p className="mb-6">Our flagship daily newsletter. The top 5 stories you need to know before 9am, curated by our editors. Sent every weekday morning.</p>
          <h2 className="text-2xl font-black mt-8 mb-3">Weekend Edition</h2>
          <p className="mb-6">A longer read for your weekend. In-depth features, analysis, and the week's most important investigations — delivered every Saturday.</p>
          <h2 className="text-2xl font-black mt-8 mb-3">Tech & Science Digest</h2>
          <p className="mb-6">The latest developments in technology, science, and health. Sent every Tuesday and Thursday.</p>
          <p className="mb-6">To subscribe, register for a free account and manage your newsletter preferences in your profile.</p>
        </>
      )
    },
    "Pricelist Publikasi": {
      description: "Daftar harga dan paket publikasi berita di Lensa Insignia. Temukan paket open publisher yang sesuai dengan kebutuhan Anda.",
      body: (
        <>
          <p className="text-xl leading-relaxed mb-8 font-serif">
            <span className="float-left text-7xl font-black leading-none pr-3 pt-2 text-ink">L</span>ensa Insignia menyediakan layanan publikasi berita yang cepat, profesional, dan tepercaya. Kami menawarkan berbagai Paket Open Publisher untuk volume penerbitan yang lebih tinggi guna memenuhi kebutuhan publikasi rilis berita, promosi, kegiatan, atau kampanye informasi Anda dengan harga yang jauh lebih terjangkau.
          </p>
          
          <div className="border border-border p-6 rounded-sm bg-gray-50 dark:bg-gray-900/30 my-8 font-sans">
            <h3 className="text-xl font-bold mb-2 font-serif text-ink">Layanan Open Publisher</h3>
            <p className="text-sm text-ink-light mb-4">Layanan khusus bagi kontributor aktif, agensi PR, penulis lepas, dan mitra media untuk menerbitkan konten secara berkelanjutan dengan harga yang jauh lebih hemat.</p>
            <p className="text-sm text-ink-light mb-4">Dengan sistem Open Publisher, Anda membeli kuota penerbitan terlebih dahulu dan dapat menggunakannya kapan saja sesuai kebutuhan editorial Anda.</p>
            <div className="border-t border-border pt-4 text-xs text-ink-light">
              * Hubungi redaksi Lensa Insignia untuk mendaftar akun penulis/publisher.
            </div>
          </div>

          <h2 className="text-2xl font-black mt-10 mb-4 font-serif text-ink border-b border-border pb-2">List Harga Paket Open Publisher</h2>
          <div className="overflow-x-auto my-6 font-sans">
            <table className="min-w-full divide-y divide-border border border-border">
              <thead className="bg-gray-50 dark:bg-gray-900/50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-bold text-ink uppercase tracking-wider">Jumlah Penerbitan</th>
                  <th className="px-6 py-3 text-left text-xs font-bold text-ink uppercase tracking-wider">Total Harga</th>
                  <th className="px-6 py-3 text-left text-xs font-bold text-ink uppercase tracking-wider">Harga per Penerbitan</th>
                  <th className="px-6 py-3 text-left text-xs font-bold text-ink uppercase tracking-wider">Status Hemat</th>
                </tr>
              </thead>
              <tbody className="bg-paper divide-y divide-border text-sm text-ink-light">
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">1 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 10.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 10.000</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-gray-100 dark:bg-gray-800 text-ink-light rounded-sm">Paket Dasar</span></td>
                </tr>
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">3 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 15.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 5.000</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 font-semibold rounded-sm">Hemat 50%</span></td>
                </tr>
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">5 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 27.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 5.400</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 font-semibold rounded-sm">Hemat 46%</span></td>
                </tr>
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">7 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 50.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 7.142</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 font-semibold rounded-sm">Hemat 28%</span></td>
                </tr>
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">15 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 100.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 6.667</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 font-semibold rounded-sm">Hemat 33%</span></td>
                </tr>
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">25 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 175.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 7.000</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400 font-semibold rounded-sm">Hemat 30%</span></td>
                </tr>
                <tr className="hover:bg-gray-50/50 dark:hover:bg-gray-900/20">
                  <td className="px-6 py-4 whitespace-nowrap font-bold">50 Penerbitan</td>
                  <td className="px-6 py-4 whitespace-nowrap text-ink font-semibold">Rp 325.000</td>
                  <td className="px-6 py-4 whitespace-nowrap">Rp 6.500</td>
                  <td className="px-6 py-4 whitespace-nowrap"><span className="px-2 py-0.5 text-xs bg-red-100 dark:bg-red-900/30 text-accent font-bold rounded-sm">Terhemat (Rp 6.500/Rilis)</span></td>
                </tr>
              </tbody>
            </table>
          </div>


          <div className="mt-8 border-t border-border pt-6 font-sans">
            <h3 className="text-xl font-bold mb-4 text-ink">Cara Pemesanan & Publikasi</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
              <div className="space-y-4">
                <div className="flex gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-accent text-white flex items-center justify-center text-xs font-bold">1</div>
                  <div>
                    <h4 className="text-sm font-bold text-ink mb-1">Pilih Paket</h4>
                    <p className="text-xs text-ink-light">Tentukan jumlah kuota penerbitan yang Anda butuhkan berdasarkan daftar harga paket Open Publisher di atas.</p>
                  </div>
                </div>
                
                <div className="flex gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-accent text-white flex items-center justify-center text-xs font-bold">2</div>
                  <div>
                    <h4 className="text-sm font-bold text-ink mb-1">Kirim ke WhatsApp Redaksi</h4>
                    <p className="text-xs text-ink-light">Kirimkan rincian pesanan Anda (nama pemesan/instansi, paket yang dipilih, beserta lampiran naskah berita) langsung ke kontak redaksi kami.</p>
                  </div>
                </div>

                <div className="flex gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-accent text-white flex items-center justify-center text-xs font-bold">3</div>
                  <div>
                    <h4 className="text-sm font-bold text-ink mb-1">Verifikasi & Input Kuota</h4>
                    <p className="text-xs text-ink-light">Tim redaksi akan memverifikasi pembayaran dan memasukkan kuota penerbitan Anda.</p>
                  </div>
                </div>
              </div>

              <div className="bg-gray-50 dark:bg-gray-900/20 p-5 border border-border rounded-sm flex flex-col justify-between">
                <div>
                  <h4 className="text-sm font-bold text-ink mb-2">Kontak Resmi Redaksi</h4>
                  <p className="text-xs text-ink-light mb-4">Untuk pemesanan paket Open Publisher, pengiriman rilis media partner, atau pertanyaan seputar ketentuan kerja sama publikasi:</p>
                  
                  <div className="space-y-2 mb-4">
                    <div className="flex justify-between items-center text-xs border-b border-border/50 pb-2">
                      <span className="text-ink-light">WhatsApp 1:</span>
                      <span className="font-mono text-ink font-semibold">082284054989</span>
                    </div>
                    <div className="flex justify-between items-center text-xs border-b border-border/50 pb-2">
                      <span className="text-ink-light">WhatsApp 2:</span>
                      <span className="font-mono text-ink font-semibold">081237729115</span>
                    </div>
                    <div className="flex justify-between items-center text-xs border-b border-border/50 pb-2">
                      <span className="text-ink-light">Jam Layanan Redaksi:</span>
                      <span className="text-ink font-semibold">24 Jam</span>
                    </div>
                    <div className="flex justify-between items-center text-xs border-b border-border/50 pb-2">
                      <span className="text-ink-light">No. Rekening BCA:</span>
                      <span className="font-mono text-ink font-semibold">4040729611</span>
                    </div>
                  </div>
                </div>
                
                <div className="flex flex-col sm:flex-row gap-2">
                  <a 
                    href="https://wa.me/6282284054989" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="flex-1 bg-accent hover:bg-red-800 text-white font-bold py-2.5 px-4 text-xs uppercase tracking-wider transition-colors text-center block rounded-sm shadow-sm"
                  >
                    WhatsApp 1
                  </a>
                  <a 
                    href="https://wa.me/6281237729115" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="flex-1 bg-accent hover:bg-red-800 text-white font-bold py-2.5 px-4 text-xs uppercase tracking-wider transition-colors text-center block rounded-sm shadow-sm"
                  >
                    WhatsApp 2
                  </a>
                </div>
              </div>
            </div>
          </div>
        </>
      )
    },
  };

  const page = content[title] ?? {
    description: `Learn more about ${title} at Lensa Insignia.`,
    body: <p className="text-xl text-ink-light">Content coming soon.</p>
  };

  return (
    <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      <SEO title={title} description={page.description} />
      <div className="w-full flex justify-center mb-8">
        <AdSlot width="728px" height="90px" className="hidden md:flex" />
        <AdSlot width="300px" height="250px" className="flex md:hidden" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 xl:col-span-9 flex flex-col">
          <header className="mb-8">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight mb-6 leading-tight">
              {title}
            </h1>
            <div className="editorial-divider-thick"></div>
          </header>

          <div className="prose prose-lg max-w-none font-serif text-ink leading-relaxed">
            {page.body}
          </div>

          <div className="w-full py-8 mt-8 border-t border-border flex justify-center">
             <AdSlot width="100%" height="150px" format="fluid" />
          </div>
        </div>

        <Sidebar />
      </div>
    </main>
  );
};

function AppContent({ initialArticles }: { initialArticles?: any[] }) {
  const { user, role, logout } = useAuth();
  const [articles, setArticles] = useState<any[]>(initialArticles && initialArticles.length > 0 ? initialArticles : ARTICLES);
  const [loading, setLoading] = useState(initialArticles && initialArticles.length > 0 ? false : true);
  const [isBoardOpen, setIsBoardOpen] = useState(false);
  // SSR hydration guard: defer client-only UI (e.g. admin floating button)
  // until after mount so server and client first-render match exactly.
  const [isClient, setIsClient] = useState(false);
  useEffect(() => { setIsClient(true); }, []);

  const fetchArticles = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('articles')
        .select('*')
        .eq('status', 'published')
        .order('createdAt', { ascending: false })
        .limit(50);
      if (error) throw error;
      const fetched = data || [];

      if (fetched.length > 0) {
        setArticles(fetched);
      } else {
        setArticles(ARTICLES);
      }
    } catch (e) {
      console.error("Error fetching articles:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // If the server already provided initialArticles (SSR hydration), skip the
    // initial fetch to avoid a data-change immediately after mount that would
    // cause content differences between server HTML and the first client render.
    // The refetch() function on ArticleContext can still be called explicitly.
    if (initialArticles && initialArticles.length > 0) return;
    fetchArticles();
  }, [fetchArticles, initialArticles]);

  return (
    <ArticleContext.Provider value={{ articles, loading, refetch: fetchArticles }}>
      <>
        <ScrollToTop />
        <div className="min-h-screen flex flex-col relative">
          <Header />
          <React.Suspense fallback={
            <main className="flex-1 flex items-center justify-center py-20">
              <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-black"></div>
            </main>
          }>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/article/:id" element={<ArticlePage />} />

            {/* Auth */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            {/* User */}
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/become-a-writer" element={<BecomeWriterPage />} />

            {/* Staff dashboards */}
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/dashboard/admin" element={<DashboardPage />} />

            {/* Legacy redirect — /admin still works */}
            <Route path="/admin" element={<DashboardPage />} />

            {/* Category pages */}
            <Route path="/author/:name" element={<AuthorPage />} />
            <Route path="/saved" element={<BookmarksPage />} />
            <Route path="/category/:slug" element={<CategoryPage />} />

            {/* Tools */}
            <Route path="/tools/stockfinder" element={<StockFinderPage />} />

            {/* Static pages */}
            <Route path="/newsletters" element={<StaticPage title="Newsletters" />} />
            <Route path="/pricelist" element={<StaticPage title="Pricelist Publikasi" />} />
            <Route path="/about" element={<StaticPage title="Sejarah Redaksi" />} />
            <Route path="/redaksi" element={<StaticPage title="Struktur Redaksi" />} />
            <Route path="/ethics" element={<StaticPage title="Kode Etik Jurnalis" />} />
            <Route path="/contact" element={<StaticPage title="Hubungi Kami" />} />
            <Route path="/terms" element={<StaticPage title="Ketentuan Redaksi" />} />
            <Route path="/privacy" element={<StaticPage title="Kebijakan Privasi" />} />
            <Route path="/cookies" element={<StaticPage title="Ketentuan Pengguna" />} />
            <Route path="/accessibility" element={<StaticPage title="Aksesibilitas" />} />

            {/* 404 */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          </React.Suspense>
          <Footer />

          {/* Floating Spark Button & Board Panel for Admin / Dev */}
          {isClient && user && (role === 'admin' || role === 'dev') && (
            <>
              {/* Spark Button in bottom corner */}
              <button type="button" 
                onClick={() => setIsBoardOpen(true)}
                className="fixed bottom-6 right-6 z-50 p-4 rounded-full text-white shadow-2xl hover:scale-110 active:scale-95 transition-all duration-300 flex items-center justify-center group cursor-pointer border-0"
                style={{ background: 'linear-gradient(135deg, #8B5CF6 0%, #EC4899 50%, #EF4444 100%)', boxShadow: '0 10px 25px -5px rgba(139, 92, 246, 0.4)' }}
                title="Admin / Dev Panel"
                id="spark-button"
              >
                <Sparkles className="w-6 h-6 text-white" />
                <span className="max-w-0 overflow-hidden group-hover:max-w-xs transition-all duration-500 ease-in-out whitespace-nowrap text-xs font-bold ml-0 group-hover:ml-2 text-white">
                  Access Board
                </span>
              </button>

              {/* Special Board Panel Overlay */}
              {isBoardOpen && (
                <div 
                  className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end transition-opacity duration-300"
                  onClick={() => setIsBoardOpen(false)}
                >
                  <div 
                    className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col transition-transform duration-300"
                    onClick={e => e.stopPropagation()}
                  >
                    {/* Header */}
                    <div className="p-6 flex justify-between items-center text-white animate-fade-in" style={{ background: 'linear-gradient(135deg, #4C1D95 0%, #1E1B4B 100%)' }}>
                      <div className="flex items-center space-x-2">
                        <Sparkles className="w-6 h-6 text-yellow-300" />
                        <div>
                          <h2 className="font-serif font-black text-xl tracking-tight text-white">Control Hub</h2>
                          <p className="text-xs text-purple-200">System Mode: {role.toUpperCase()}</p>
                        </div>
                      </div>
                      <button type="button" 
                        onClick={() => setIsBoardOpen(false)}
                        className="text-white/80 hover:text-white hover:bg-white/10 p-1.5 rounded-full transition-colors cursor-pointer border-0 bg-transparent"
                      >
                        <X className="w-6 h-6" />
                      </button>
                    </div>

                    {/* Body */}
                    <div className="flex-1 overflow-y-auto p-6 space-y-6">
                      {/* Active User profile card */}
                      <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                        <span className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Authenticated User</span>
                        <div className="flex items-center space-x-3">
                          <div className="p-2.5 bg-purple-100 rounded-full text-purple-700">
                            <ShieldAlert className="w-6 h-6" />
                          </div>
                          <div className="overflow-hidden">
                            <div className="font-bold text-gray-900 text-sm truncate max-w-[280px]">{user.email}</div>
                            <div className="text-xs text-gray-500 flex items-center gap-1 mt-0.5 font-bold">
                              <span className="inline-block w-2.5 h-2.5 bg-green-500 rounded-full"></span> Role: <span className="font-semibold text-purple-700 capitalize">{role}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Navigation list */}
                      <div>
                        <span className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">System Navigation</span>
                        <div className="grid grid-cols-2 gap-3">
                          <Link 
                            to="/admin" 
                            onClick={() => setIsBoardOpen(false)}
                            className="p-4 bg-purple-50 border border-purple-100 rounded-lg hover:bg-purple-100 hover:border-purple-200 transition-all text-center flex flex-col items-center justify-center gap-2 group cursor-pointer text-decoration-none"
                          >
                            <Activity className="w-6 h-6 text-purple-750 group-hover:scale-110 transition-transform" />
                            <span className="text-xs font-bold text-purple-900">Articles Panel</span>
                          </Link>
                          <Link 
                            to="/admin" 
                            state={{ tab: 'users' }}
                            onClick={() => setIsBoardOpen(false)}
                            className="p-4 bg-indigo-50 border border-indigo-100 rounded-lg hover:bg-indigo-100 hover:border-indigo-200 transition-all text-center flex flex-col items-center justify-center gap-2 group cursor-pointer text-decoration-none"
                          >
                            <Users className="w-6 h-6 text-indigo-600 group-hover:scale-110 transition-transform" />
                            <span className="text-xs font-bold text-indigo-900">User Manager</span>
                          </Link>
                        </div>
                      </div>

                      {/* Developer specific promo board */}
                      {role === 'dev' && (
                        <div className="border border-red-200 bg-red-50/50 p-4 rounded-lg space-y-3">
                          <div className="flex items-center space-x-2 text-red-700">
                            <Award className="w-5 h-5 font-bold" />
                            <span className="text-sm font-bold">Developer Promotion Tools</span>
                          </div>
                          <p className="text-xs text-gray-600 leading-normal">
                            You have Developer credentials. You can view all users, modify roles, and promote any user directly to **Admin** or **Dev** status.
                          </p>
                          <Link 
                            to="/admin"
                            state={{ tab: 'users' }}
                            onClick={() => setIsBoardOpen(false)}
                            className="w-full block text-center bg-red-650 hover:bg-red-750 text-white py-2 rounded text-xs font-bold transition-all shadow-sm text-decoration-none"
                          >
                            Promote Users to Admin
                          </Link>
                        </div>
                      )}

                      {/* Live System Stats */}
                      <div>
                        <span className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Live Statistics</span>
                        <div className="bg-gray-50 border border-gray-200 rounded-lg divide-y divide-gray-200">
                          <div className="p-3.5 flex justify-between items-center text-sm">
                            <span className="text-gray-600 flex items-center gap-1.5"><FileText className="w-4 h-4 text-gray-400" /> Active Articles</span>
                            <span className="font-bold text-gray-900">{articles.length}</span>
                          </div>
                          <div className="p-3.5 flex justify-between items-center text-sm">
                            <span className="text-gray-600 flex items-center gap-1.5"><ShieldAlert className="w-4 h-4 text-gray-400" /> Clearance Level</span>
                            <span className="px-2.5 py-0.5 bg-purple-100 text-purple-800 rounded text-xs font-bold uppercase">{role}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer */}
                    <div className="p-6 border-t border-gray-150 bg-gray-50 text-center">
                      <button type="button" 
                        onClick={async () => { await logout(); setIsBoardOpen(false); }}
                        className="text-red-650 hover:text-red-800 font-bold text-sm flex items-center justify-center gap-1.5 w-full py-2.5 border border-red-200 hover:bg-red-50 rounded transition-colors cursor-pointer bg-transparent"
                      >
                        <LogOut className="w-4 h-4" /> Sign Out from System
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </>
    </ArticleContext.Provider>
  );
}

export default function App({ initialArticles }: { initialArticles?: any[] } = {}) {
  return (
    <HelmetProvider>
      <AuthProvider>
        <Router>
          <AppContent initialArticles={initialArticles} />
        </Router>
      </AuthProvider>
    </HelmetProvider>
  );
}

/**
 * AppSSR — used by the server entry (entry-server.tsx).
 * StaticRouter, HelmetProvider, and AuthProvider are provided externally,
 * so this just renders the article context + content routes.
 */
export function AppSSR({ initialArticles }: { initialArticles?: any[] }) {
  return <AppContent initialArticles={initialArticles} />;
}
