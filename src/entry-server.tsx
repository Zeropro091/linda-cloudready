/**
 * Server entry point — renders the app to an HTML string on each request.
 * Pre-fetches article data from Supabase so article pages render fully on SSR.
 */
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { createClient } from '@supabase/supabase-js';
import { AuthProvider } from './components/AuthProvider';
import { AppSSR } from './App';

// In-memory cache for SSR article queries to avoid redundant Supabase calls on every request
let ssrCache: { data: any[]; expiry: number } | null = null;
const SSR_CACHE_TTL = 30_000; // 30 seconds

/** Clear cache periodically if it grows or expires to prevent memory accumulation */
setInterval(() => {
  if (ssrCache && Date.now() >= ssrCache.expiry) {
    ssrCache = null;
  }
}, 60_000);

/** Fetch published articles server-side for SSR hydration. */
async function fetchArticlesSSR(url?: string): Promise<any[]> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || '';

  if (!supabaseUrl || !supabaseKey) {
    console.warn('[SSR] Supabase credentials missing, skipping fetch.');
    return [];
  }

  try {
    const client = createClient(supabaseUrl, supabaseKey);
    
    // 1. Fetch latest 50 articles (cached or fresh)
    const timeout = new Promise<any[]>((_, reject) => 
      setTimeout(() => reject(new Error('Fetch timeout')), 5000)
    );

    const fetchData = async () => {
      if (ssrCache && Date.now() < ssrCache.expiry) {
        console.log('[SSR] Returning cached articles (' + ssrCache.data.length + ' items)');
        return ssrCache.data;
      }
      const { data, error } = await client
        .from('articles')
        .select('*')
        .eq('status', 'published')
        .order('createdAt', { ascending: false })
        .limit(50);

      if (error) throw error;
      const fetched = data || [];
      ssrCache = { data: fetched, expiry: Date.now() + SSR_CACHE_TTL };
      console.log('[SSR] Fetched & cached ' + fetched.length + ' articles for ' + (SSR_CACHE_TTL / 1000) + 's');
      return fetched;
    };

    let articles = await Promise.race([fetchData(), timeout]);

    // 2. Fetch specific article if requested and not in the latest 50
    if (url && url.startsWith('/article/')) {
      const match = url.match(/^\/article\/([^/?#]+)/);
      if (match) {
        const slugOrId = decodeURIComponent(match[1]);
        const found = articles.find((a: any) => a.id === slugOrId || a.slug === slugOrId);
        if (!found) {
          console.log(`[SSR] Article "${slugOrId}" not in latest 50. Fetching specifically...`);
          const { data: specificData, error: specificErr } = await client
            .from('articles')
            .select('*')
            .eq('status', 'published')
            .or(`id.eq.${slugOrId},slug.eq.${slugOrId}`)
            .maybeSingle();
          
          if (specificErr) {
            console.warn(`[SSR] Failed to fetch specific article ${slugOrId}:`, specificErr.message);
          } else if (specificData) {
            console.log(`[SSR] Successfully fetched specific article: ${specificData.title}`);
            articles = [specificData, ...articles];
          }
        }
      }
    }

    return articles;
  } catch (e: any) {
    console.error('[SSR] Failed to fetch articles:', e.message || e);
    // If cache exists but expired, serve stale data as a fallback
    if (ssrCache && ssrCache.data.length > 0) {
      console.log('[SSR] Serving stale cache as fallback (' + ssrCache.data.length + ' items)');
      return ssrCache.data;
    }
    return [];
  }
}

export async function render(url: string) {
  const helmetContext: Record<string, any> = {};

  // Pre-fetch articles so article detail pages render with content
  const initialArticles = await fetchArticlesSSR(url);

  // Detect 404: if this is an article URL and the article wasn't found in fetched data
  let is404 = false;
  if (url && url.startsWith('/article/')) {
    const match = url.match(/^\/article\/([^/?#]+)/);
    if (match) {
      const slugOrId = decodeURIComponent(match[1]);
      const found = initialArticles.find((a: any) => a.id === slugOrId || a.slug === slugOrId);
      if (!found) {
        is404 = true;
      }
    }
  }

  const html = renderToString(
    <StrictMode>
      <HelmetProvider context={helmetContext}>
        <AuthProvider>
          <StaticRouter location={url}>
            <AppSSR initialArticles={initialArticles} />
          </StaticRouter>
        </AuthProvider>
      </HelmetProvider>
    </StrictMode>,
  );

  return {
    html,
    helmetContext: helmetContext.helmet,
    is404,
    // Serialise initial data to inject into the page for client hydration
    initialData: JSON.stringify(initialArticles).replace(/</g, '\\u003c'),
  };
}
