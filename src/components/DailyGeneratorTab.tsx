/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Daily Generator Tab — DEV ONLY
 * Scrapes Google News RSS, creates articles with fake Indonesian authors.
 * NOT for production. Do NOT push to GitHub without approval.
 */
import React, { useState } from 'react';
import { Newspaper, Loader2, CheckCircle, AlertCircle, RefreshCw, Zap, Globe, Trash2, Image as ImageIcon, Eye, X, ExternalLink, Edit3 } from 'lucide-react';
import { useAuth } from './AuthProvider';
import MarkdownRenderer from './MarkdownRenderer';

const CATEGORIES = ['World', 'Politics', 'Business', 'Tech', 'Science', 'Health', 'Sports', 'Arts'];

const CATEGORY_UUID_MAP: Record<string, string> = {
  'Business':  'aaaaaaaa-0000-0000-0000-000000000001',
  'World':     'aaaaaaaa-0000-0000-0000-000000000002',
  'Tech':      'aaaaaaaa-0000-0000-0000-000000000003',
  'Science':   'aaaaaaaa-0000-0000-0000-000000000004',
  'Politics':  'aaaaaaaa-0000-0000-0000-000000000005',
  'Health':    'aaaaaaaa-0000-0000-0000-000000000006',
  'Sports':    'aaaaaaaa-0000-0000-0000-000000000007',
  'Arts':      'aaaaaaaa-0000-0000-0000-000000000008',
};

const FAKE_AUTHORS = [
  { name: 'Gavin Dewanta', role: 'Editor' },
  { name: 'Raka Mahardika', role: 'Senior Reporter' },
  { name: 'Anisa Putri Lestari', role: 'Staff Writer' },
  { name: 'Bayu Aditya Pratama', role: 'Correspondent' },
  { name: 'Sari Dewi Anggraini', role: 'Feature Writer' },
  { name: 'Made Arga Wijaya', role: 'Investigative Journalist' },
  { name: 'Dinda Paramitha', role: 'News Analyst' },
  { name: 'Rizky Ananda Putra', role: 'Foreign Correspondent' },
  { name: 'Nadia Kusuma', role: 'Digital Reporter' },
  { name: 'Arief Wicaksono', role: 'Political Analyst' },
  { name: 'Putri Maharani', role: 'Culture Editor' },
  { name: 'Fajar Nugroho', role: 'Sports Correspondent' },
  { name: 'Laras Setiawati', role: 'Health Reporter' },
  { name: 'Dimas Prasetyo', role: 'Tech Columnist' },
  { name: 'Ayu Kartika Sari', role: 'Environment Correspondent' },
];

function slugify(text: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')   // strip everything except letters, digits, spaces
    .trim()
    .replace(/\s+/g, '-')          // spaces → hyphens
    .replace(/-+/g, '-')           // collapse multiple hyphens
    .replace(/^-+|-+$/g, '')       // trim leading/trailing hyphens
    .slice(0, 74);
  return base ? `${base}-${rand}` : rand;
}

function getRandomAuthor(usedNames: Set<string>) {
  const available = FAKE_AUTHORS.filter(a => !usedNames.has(a.name));
  const pool = available.length > 0 ? available : FAKE_AUTHORS;
  return pool[Math.floor(Math.random() * pool.length)];
}

interface ScrapedItem {
  title: string;
  source: string;
  link: string;
  pubDate: string;
  description: string;
  fullContent?: string;
  generatedContent?: string;
  customTitle?: string;
  customContent?: string;
  author?: { name: string; role: string };
  imageUrl?: string | null;
}

interface CategoryResult {
  category: string;
  items: ScrapedItem[];
  selectedIndex: number;
  status: 'idle' | 'loading' | 'loaded' | 'publishing' | 'published' | 'error';
  error?: string;
  ogImage?: string | null;
}

function generateArticleContent(item: ScrapedItem, category: string): string {
  const cleanDesc = (item.description || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, '').trim();

  // ── REAL CONTENT PATH — semua paragraf dari awal sampai selesai ────────────
  if (item.fullContent && item.fullContent.length > 150) {
    // Deduplikasi paragraf yang terlalu mirip
    const seen = new Set<string>();
    const paras = item.fullContent
      .split('\n\n')
      .map(p => p.trim())
      .filter(p => {
        if (p.length < 40) return false;
        const key = p.slice(0, 60).toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    const sourceCredit = item.source
      ? `*Laporan ini bersumber dari **${item.source}**.*`
      : '';

    // Paragraf pembuka (lede) — 3 paragraf pertama tanpa header seksi
    const LEDE_COUNT = Math.min(3, paras.length);
    const lede = paras.slice(0, LEDE_COUNT);

    // Sisa paragraf dibagi 3 seksi secara merata
    const rest = paras.slice(LEDE_COUNT);
    const third = Math.ceil(rest.length / 3) || 1;
    const sec1 = rest.slice(0, third);
    const sec2 = rest.slice(third, third * 2);
    const sec3 = rest.slice(third * 2);

    let article = lede.join('\n\n') + '\n\n';
    if (sourceCredit) article += sourceCredit + '\n\n';
    if (sec1.length) article += `## Latar Belakang\n\n${sec1.join('\n\n')}\n\n`;
    if (sec2.length) article += `## Perkembangan\n\n${sec2.join('\n\n')}\n\n`;
    if (sec3.length) article += `## Analisis\n\n${sec3.join('\n\n')}\n\n`;
    article += `---\n${sourceCredit}`;
    return article;
  }

  // ── FALLBACK: description + boilerplate ───────────────────────────────────
  const source = item.source ? ` Originally reported by ${item.source}.` : '';
  return `${cleanDesc || item.title + ' represents a significant development in the ' + category.toLowerCase() + ' sector.'}${source}

## Key Developments

The latest reports indicate that this development has drawn attention from experts and analysts worldwide. Stakeholders from various sectors have begun weighing in on the implications of these events.

> "This is a pivotal moment that could reshape how we think about ${category.toLowerCase()} in the coming years," said an industry analyst familiar with the matter.

## What This Means

As the situation continues to unfold, observers note several important factors:

- **Immediate impact**: The effects are already being felt across related industries and communities
- **Long-term implications**: Experts suggest this could set new precedents for future developments
- **Global perspective**: International observers are closely monitoring the situation for broader implications

## Looking Ahead

While it remains to be seen how this will develop, one thing is clear: the landscape of ${category.toLowerCase()} news is evolving rapidly. Industry leaders and policymakers alike will need to adapt to these changing dynamics.

*This is a developing story. Updates will follow as more information becomes available.*`;
}

const REGIONS = [
  { id: 'us', label: '🌍 International (EN)', hl: 'en', gl: 'US', ceid: 'US:en' },
  { id: 'id', label: '🇮🇩 Indonesia (ID)', hl: 'id', gl: 'ID', ceid: 'ID:id' },
  { id: 'uk', label: '🇬🇧 United Kingdom (EN)', hl: 'en', gl: 'GB', ceid: 'GB:en' },
  { id: 'jp', label: '🇯🇵 Japan (JA)', hl: 'ja', gl: 'JP', ceid: 'JP:ja' },
  { id: 'kr', label: '🇰🇷 Korea (KO)', hl: 'ko', gl: 'KR', ceid: 'KR:ko' },
  { id: 'de', label: '🇩🇪 Germany (DE)', hl: 'de', gl: 'DE', ceid: 'DE:de' },
  { id: 'fr', label: '🇫🇷 France (FR)', hl: 'fr', gl: 'FR', ceid: 'FR:fr' },
  { id: 'es', label: '🇪🇸 Spain (ES)', hl: 'es', gl: 'ES', ceid: 'ES:es' },
];

export default function DailyGeneratorTab() {
  const { user } = useAuth();
  const [region, setRegion] = useState(REGIONS[0]);
  const [results, setResults] = useState<CategoryResult[]>(
    CATEGORIES.map(c => ({ category: c, items: [], selectedIndex: 0, status: 'idle' }))
  );
  const [globalStatus, setGlobalStatus] = useState<'idle' | 'scraping' | 'done' | 'publishing'>('idle');

  const [previewArticle, setPreviewArticle] = useState<{
    item: ScrapedItem;
    category: string;
    categoryIndex: number;
    itemIndex: number;
  } | null>(null);
  const [activeModalTab, setActiveModalTab] = useState<'preview' | 'edit'>('preview');

  // Scrape all categories
  const scrapeAll = async () => {
    setPreviewArticle(null);
    setGlobalStatus('scraping');
    const updated = [...results].map(r => ({ ...r, status: 'loading' as const, items: [], error: undefined }));
    setResults(updated);

    const promises = CATEGORIES.map(async (cat, i) => {
      try {
        const resp = await fetch(`/api/scrape-news?category=${encodeURIComponent(cat)}&hl=${region.hl}&gl=${region.gl}&ceid=${region.ceid}`);
        const data = await resp.json();
        return { index: i, items: data.items || [], status: 'loaded' as const };
      } catch (err: any) {
        return { index: i, items: [], status: 'error' as const, error: err.message };
      }
    });

    const settled = await Promise.all(promises);
    setResults(prev => {
      const next = [...prev];
      for (const s of settled) {
        next[s.index] = { ...next[s.index], items: s.items, status: s.status, error: (s as any).error, selectedIndex: 0 };
      }
      return next;
    });
    setGlobalStatus('done');
  };

  // Publish all loaded articles
  const publishAll = async () => {
    setGlobalStatus('publishing');
    const usedNames = new Set<string>();

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status !== 'loaded' || r.items.length === 0) continue;

      setResults(prev => {
        const next = [...prev];
        next[i] = { ...next[i], status: 'publishing' };
        return next;
      });

      const item = r.items[r.selectedIndex];
      const author = item.author || getRandomAuthor(usedNames);
      usedNames.add(author.name);

      const title = item.customTitle || item.title;
      const slug = slugify(title);
      const content = item.customContent || item.generatedContent || generateArticleContent(item, r.category);
      const excerpt = (item.description || title).slice(0, 155);

      try {
        const now = new Date().toISOString();
        const contentArr = content.split(/\n{2,}/).filter(p => p.trim() !== '');
        const resp = await fetch('/api/publish-article', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            subtitle: `${item.source ? 'Originally reported by ' + item.source : 'Breaking developments in ' + r.category.toLowerCase()}`,
            slug,
            author: author.name,
            role: author.role,
            category: r.category,
            category_id: CATEGORY_UUID_MAP[r.category] || null,
            author_id: user?.id || null,
            excerpt,
            contentArr,
            contentStr: content,
            imageUrl: item.imageUrl || null,
            status: 'published',
            published_at: now,
            createdAt: now,
            updatedAt: now,
            date: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase(),
            time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          }),
        });
        const result = await resp.json();
        const errorMsg = result.error;

        setResults(prev => {
          const next = [...prev];
          next[i] = { ...next[i], status: errorMsg ? 'error' : 'published', error: errorMsg };
          return next;
        });
      } catch (err: any) {
        setResults(prev => {
          const next = [...prev];
          next[i] = { ...next[i], status: 'error', error: err.message };
          return next;
        });
      }
    }
    setGlobalStatus('done');
  };

  const openPreview = (categoryIndex: number, itemIndex: number) => {
    const nextResults = [...results];
    const catResult = { ...nextResults[categoryIndex] };
    const items = [...catResult.items];
    const item = { ...items[itemIndex] };

    if (!item.generatedContent) {
      item.generatedContent = generateArticleContent(item, catResult.category);
    }
    
    if (!item.author) {
      const usedNames = new Set<string>();
      results.forEach(res => {
        res.items.forEach(it => {
          if (it?.author) usedNames.add(it.author.name);
        });
      });
      item.author = getRandomAuthor(usedNames);
    }

    items[itemIndex] = item;
    catResult.items = items;
    nextResults[categoryIndex] = catResult;
    setResults(nextResults);

    setActiveModalTab('preview');
    setPreviewArticle({
      item,
      category: catResult.category,
      categoryIndex,
      itemIndex
    });
  };

  const publishSingleArticle = async (categoryIndex: number) => {
    const r = results[categoryIndex];
    if (r.items.length === 0) return;

    setResults(prev => {
      const next = [...prev];
      next[categoryIndex] = { ...next[categoryIndex], status: 'publishing', error: undefined };
      return next;
    });

    const item = r.items[r.selectedIndex];
    const author = item.author || getRandomAuthor(new Set());
    const title = item.customTitle || item.title;
    const slug = slugify(title);
    const content = item.customContent || item.generatedContent || generateArticleContent(item, r.category);
    const excerpt = (item.description || title).slice(0, 155);

    try {
      const now = new Date().toISOString();
      const contentArr = content.split(/\n{2,}/).filter(p => p.trim() !== '');
      const resp = await fetch('/api/publish-article', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          subtitle: `${item.source ? 'Originally reported by ' + item.source : 'Breaking developments in ' + r.category.toLowerCase()}`,
          slug,
          author: author.name,
          role: author.role,
          category: r.category,
          category_id: CATEGORY_UUID_MAP[r.category] || null,
          author_id: user?.id || null,
          excerpt,
          contentArr,
          contentStr: content,
          imageUrl: item.imageUrl || null,
          status: 'published',
          published_at: now,
          createdAt: now,
          updatedAt: now,
          date: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase(),
          time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        }),
      });
      const result = await resp.json();
      const errorMsg = result.error;

      setResults(prev => {
        const next = [...prev];
        next[categoryIndex] = { ...next[categoryIndex], status: errorMsg ? 'error' : 'published', error: errorMsg };
        return next;
      });

      // Update local preview state to show success
      setPreviewArticle(prev => {
        if (prev && prev.categoryIndex === categoryIndex) {
          return {
            ...prev,
            item: {
              ...prev.item,
              status: errorMsg ? 'error' : 'published'
            } as any
          };
        }
        return prev;
      });
    } catch (err: any) {
      setResults(prev => {
        const next = [...prev];
        next[categoryIndex] = { ...next[categoryIndex], status: 'error', error: err.message };
        return next;
      });
    }
  };

  const loadedCount = results.filter(r => r.status === 'loaded' || r.status === 'published').length;
  const publishedCount = results.filter(r => r.status === 'published').length;

  const statusIcon = (s: string) => {
    switch (s) {
      case 'loading': case 'publishing': return <Loader2 size={14} className="animate-spin text-blue-500" />;
      case 'loaded': return <CheckCircle size={14} className="text-emerald-500" />;
      case 'published': return <CheckCircle size={14} className="text-green-600" />;
      case 'error': return <AlertCircle size={14} className="text-red-500" />;
      default: return <Globe size={14} className="text-gray-300" />;
    }
  };

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px 16px' }}>
      {/* Header */}
      <div className="flex items-center justify-between mb-6 pb-4" style={{ borderBottom: '2px solid #111' }}>
        <div className="flex items-center gap-3">
          <Newspaper size={22} />
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Daily Generator</h2>
            <p style={{ fontSize: 12, color: '#6b7280' }}>Scrape Google News → create 8 articles with fake authors</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span style={{ fontSize: 11, color: '#9ca3af', background: '#fef3c7', padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
            🔒 DEV ONLY
          </span>
        </div>
      </div>

      {/* Region selector */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <span style={{ fontSize: 12, fontWeight: 600, color: '#374151' }}>📡 Source Region:</span>
        <div className="flex flex-wrap gap-1.5">
          {REGIONS.map(r => (
            <button
              key={r.id}
              onClick={() => setRegion(r)}
              className="px-3 py-1.5 rounded-full text-xs font-medium transition-all"
              style={{
                border: region.id === r.id ? '2px solid #1D9E75' : '1px solid #d1d5db',
                background: region.id === r.id ? '#E1F5EE' : '#fff',
                color: region.id === r.id ? '#0F6E56' : '#6b7280',
                cursor: 'pointer',
                fontWeight: region.id === r.id ? 700 : 500,
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={scrapeAll}
          disabled={globalStatus === 'scraping' || globalStatus === 'publishing'}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold transition-all disabled:opacity-50"
          style={{ background: '#111', color: '#fff', border: 'none', cursor: globalStatus === 'scraping' ? 'not-allowed' : 'pointer' }}
        >
          {globalStatus === 'scraping' ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {globalStatus === 'scraping' ? 'Scraping...' : '🔄 Load Daily News'}
        </button>

        {loadedCount > 0 && publishedCount < loadedCount && (
          <button
            onClick={publishAll}
            disabled={globalStatus === 'publishing'}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold transition-all disabled:opacity-50"
            style={{ background: '#1D9E75', color: '#fff', border: 'none', cursor: globalStatus === 'publishing' ? 'not-allowed' : 'pointer' }}
          >
            {globalStatus === 'publishing' ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />}
            {globalStatus === 'publishing' ? 'Publishing...' : `⚡ Publish All (${loadedCount})`}
          </button>
        )}

        {publishedCount > 0 && (
          <span className="text-sm font-semibold" style={{ color: '#1D9E75' }}>
            ✅ {publishedCount}/{CATEGORIES.length} published
          </span>
        )}
      </div>

      {/* Category cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {results.map((r, i) => (
          <div
            key={r.category}
            className="rounded-lg overflow-hidden transition-all"
            style={{
              border: r.status === 'published' ? '2px solid #1D9E75' : r.status === 'error' ? '2px solid #ef4444' : '1px solid #e5e7eb',
              background: r.status === 'published' ? '#f0fdf4' : '#fff',
            }}
          >
            {/* Card header */}
            <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #e5e7eb', background: '#f9fafb' }}>
              <div className="flex items-center gap-2">
                {statusIcon(r.status)}
                <span style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{r.category}</span>
              </div>
              <span style={{ fontSize: 10, color: '#9ca3af' }}>
                {r.status === 'published' ? '✅ Published' : r.status === 'loaded' ? `${r.items.length} headlines` : r.status === 'error' ? '❌ Error' : '—'}
              </span>
            </div>

            {/* Card body */}
            <div style={{ padding: 12, minHeight: 80 }}>
              {r.status === 'idle' && (
                <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', paddingTop: 16 }}>
                  Click "Load Daily News" to fetch headlines
                </div>
              )}

              {r.status === 'loading' && (
                <div className="flex items-center justify-center gap-2" style={{ paddingTop: 16, fontSize: 12, color: '#6b7280' }}>
                  <Loader2 size={14} className="animate-spin" /> Fetching {r.category} news...
                </div>
              )}

              {r.status === 'error' && (
                <div style={{ fontSize: 12, color: '#ef4444', textAlign: 'center', paddingTop: 12 }}>
                  {r.error || 'Failed to fetch'}
                </div>
              )}

              {(r.status === 'loaded' || r.status === 'publishing' || r.status === 'published') && r.items.length > 0 && (
                <div>
                  {/* Selected headline */}
                  <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.4, marginBottom: 6, color: '#111' }}>
                    {r.items[r.selectedIndex]?.customTitle || r.items[r.selectedIndex]?.title}
                  </div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 8 }}>
                    via <span style={{ fontWeight: 600 }}>{r.items[r.selectedIndex]?.source || 'Unknown'}</span>
                  </div>

                  {/* Headline selector and View button */}
                  <div className="flex items-center justify-between flex-wrap gap-2 mt-3">
                    {/* Headline selector */}
                    {r.items.length > 1 ? (
                      <div className="flex flex-wrap gap-1">
                        {r.items.map((item, j) => (
                          <button
                            key={j}
                            onClick={() => {
                              setResults(prev => {
                                const next = [...prev];
                                next[i] = { ...next[i], selectedIndex: j };
                                return next;
                              });
                            }}
                            className="rounded-full transition-colors"
                            style={{
                              width: 22, height: 22, fontSize: 10, fontWeight: 600,
                              border: j === r.selectedIndex ? '2px solid #1D9E75' : '1px solid #d1d5db',
                              background: j === r.selectedIndex ? '#E1F5EE' : '#fff',
                              color: j === r.selectedIndex ? '#0F6E56' : '#6b7280',
                              cursor: 'pointer',
                            }}
                            title={item.title}
                          >
                            {j + 1}
                          </button>
                        ))}
                      </div>
                    ) : <div />}
                    
                    {/* View/Preview button */}
                    <button
                      onClick={() => openPreview(i, r.selectedIndex)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 hover:text-black font-semibold transition-all border-0 cursor-pointer ml-auto"
                      style={{ fontSize: 11 }}
                    >
                      <Eye size={13} /> {r.status === 'published' ? 'View Article' : 'View & Edit'}
                    </button>
                  </div>

                  {r.status === 'published' && (
                    <div className="flex items-center gap-2 mt-3 pt-2.5" style={{ fontSize: 12, color: '#1D9E75', fontWeight: 600, borderTop: '1px dashed #1D9E75' }}>
                      <CheckCircle size={14} /> Article published successfully
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Author pool preview */}
      <div className="mt-8 pt-6" style={{ borderTop: '1px solid #e5e7eb' }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
          Fake Author Pool ({FAKE_AUTHORS.length} authors)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FAKE_AUTHORS.map(a => (
            <span key={a.name} className="inline-flex items-center gap-1.5 rounded-full" style={{ fontSize: 11, background: '#f3f4f6', color: '#374151', padding: '3px 10px', border: '1px solid #e5e7eb' }}>
              <img src={`https://api.dicebear.com/7.x/notionists/svg?seed=${a.name}`} className="w-4 h-4 rounded-full" />
              {a.name} <span style={{ color: '#9ca3af' }}>· {a.role}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Preview Modal */}
      {previewArticle && (
        <div 
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 transition-all duration-300"
          onClick={() => {
            if (results[previewArticle.categoryIndex].status !== 'publishing') {
              setPreviewArticle(null);
            }
          }}
        >
          <div 
            className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden transform scale-100 transition-all border border-gray-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <span className="px-2.5 py-1 bg-purple-100 text-purple-700 text-xs font-bold rounded-md uppercase tracking-wider">
                  {previewArticle.category}
                </span>
                <h3 className="text-lg font-bold text-gray-800">Article Preview</h3>
              </div>
              <button 
                onClick={() => setPreviewArticle(null)}
                disabled={results[previewArticle.categoryIndex].status === 'publishing'}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-650 hover:bg-gray-100 transition-all border-none bg-transparent cursor-pointer disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex border-b border-gray-100 px-6 bg-gray-50/50">
              <button
                onClick={() => setActiveModalTab('preview')}
                className={`py-3 px-4 text-sm font-semibold transition-all border-0 bg-transparent cursor-pointer flex items-center gap-1.5 ${
                  activeModalTab === 'preview'
                    ? 'border-b-2 border-emerald-600 text-emerald-600 font-bold'
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                <Eye size={15} /> Preview Article
              </button>
              
              {results[previewArticle.categoryIndex].status !== 'published' && (
                <button
                  onClick={() => setActiveModalTab('edit')}
                  className={`py-3 px-4 text-sm font-semibold transition-all border-0 bg-transparent cursor-pointer flex items-center gap-1.5 ${
                    activeModalTab === 'edit'
                      ? 'border-b-2 border-emerald-600 text-emerald-600 font-bold'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <Edit3 size={15} /> Edit Content
                </button>
              )}
            </div>

            {/* Modal Body */}
            {activeModalTab === 'preview' ? (
              <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6 bg-white">
                {/* Title & Subtitle */}
                <div className="space-y-2">
                  <h1 className="text-2xl md:text-3xl font-extrabold text-gray-900 leading-tight">
                    {previewArticle.item.customTitle || previewArticle.item.title}
                  </h1>
                  <p className="text-sm md:text-base text-gray-500 italic">
                    {previewArticle.item.source ? `Originally reported by ${previewArticle.item.source}` : `Breaking developments in ${previewArticle.category.toLowerCase()}`}
                  </p>
                </div>

                {/* Author info & Pub Date */}
                <div className="flex items-center gap-3 py-3 border-y border-gray-100 text-sm text-gray-650">
                  <img 
                    src={`https://api.dicebear.com/7.x/notionists/svg?seed=${previewArticle.item.author?.name}`} 
                    className="w-10 h-10 rounded-full bg-gray-50 border border-gray-250" 
                  />
                  <div>
                    <p className="font-bold text-gray-800 text-sm">{previewArticle.item.author?.name}</p>
                    <p className="text-xs text-gray-400 font-semibold">{previewArticle.item.author?.role}</p>
                  </div>
                  <div className="ml-auto text-xs text-gray-400 text-right">
                    <p className="font-semibold">{new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                    <p className="font-mono text-[10px] mt-0.5">{new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</p>
                  </div>
                </div>

                {/* Cover Image */}
                {previewArticle.item.imageUrl && (
                  <div className="w-full max-h-[360px] overflow-hidden rounded-lg border border-gray-200 shadow-sm">
                    <img 
                      src={previewArticle.item.imageUrl} 
                      alt="Article Cover" 
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                {/* Content body rendered via MarkdownRenderer */}
                <div className="prose max-w-none text-gray-800 leading-relaxed font-sans mt-4">
                  <MarkdownRenderer source={previewArticle.item.customContent || previewArticle.item.generatedContent || ''} />
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-gray-50/30">
                {/* Title field */}
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">
                    Article Title
                  </label>
                  <input
                    type="text"
                    value={previewArticle.item.customTitle ?? previewArticle.item.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setResults(prev => {
                        const next = [...prev];
                        const catResult = { ...next[previewArticle.categoryIndex] };
                        const items = [...catResult.items];
                        items[previewArticle.itemIndex] = {
                          ...items[previewArticle.itemIndex],
                          customTitle: val
                        };
                        catResult.items = items;
                        next[previewArticle.categoryIndex] = catResult;
                        
                        setPreviewArticle(prevPreview => prevPreview ? {
                          ...prevPreview,
                          item: { ...prevPreview.item, customTitle: val }
                        } : null);

                        return next;
                      });
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-550 text-sm font-semibold"
                    placeholder="Enter custom title"
                  />
                </div>

                {/* Author selector field */}
                <div>
                  <label className="block text-xs font-bold text-gray-550 uppercase tracking-wider mb-1">
                    Assigned Author
                  </label>
                  <select
                    value={previewArticle.item.author?.name || ''}
                    onChange={(e) => {
                      const selectedName = e.target.value;
                      const newAuthor = FAKE_AUTHORS.find(a => a.name === selectedName);
                      if (!newAuthor) return;

                      setResults(prev => {
                        const next = [...prev];
                        const catResult = { ...next[previewArticle.categoryIndex] };
                        const items = [...catResult.items];
                        items[previewArticle.itemIndex] = {
                          ...items[previewArticle.itemIndex],
                          author: newAuthor
                        };
                        catResult.items = items;
                        next[previewArticle.categoryIndex] = catResult;
                        
                        setPreviewArticle(prevPreview => prevPreview ? {
                          ...prevPreview,
                          item: { ...prevPreview.item, author: newAuthor }
                        } : null);

                        return next;
                      });
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-550 text-sm font-semibold"
                  >
                    {FAKE_AUTHORS.map(a => (
                      <option key={a.name} value={a.name}>
                        {a.name} ({a.role})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Cover Image URL field */}
                <div className="mt-2">
                  <label className="block text-xs font-bold text-gray-550 uppercase tracking-wider mb-1">
                    Cover Image URL
                  </label>
                  <input
                    type="text"
                    value={previewArticle.item.imageUrl ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setResults(prev => {
                        const next = [...prev];
                        const catResult = { ...next[previewArticle.categoryIndex] };
                        const items = [...catResult.items];
                        items[previewArticle.itemIndex] = {
                          ...items[previewArticle.itemIndex],
                          imageUrl: val || null
                        };
                        catResult.items = items;
                        next[previewArticle.categoryIndex] = catResult;
                        
                        setPreviewArticle(prevPreview => prevPreview ? {
                          ...prevPreview,
                          item: { ...prevPreview.item, imageUrl: val || null }
                        } : null);

                        return next;
                      });
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-550 text-sm font-semibold"
                    placeholder="Enter image URL (optional)"
                  />
                </div>

                {/* Content field */}
                <div className="flex flex-col min-h-[350px]">
                  <label className="block text-xs font-bold text-gray-550 uppercase tracking-wider mb-1">
                    Article Content (Markdown)
                  </label>
                  <textarea
                    value={previewArticle.item.customContent ?? previewArticle.item.generatedContent ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setResults(prev => {
                        const next = [...prev];
                        const catResult = { ...next[previewArticle.categoryIndex] };
                        const items = [...catResult.items];
                        items[previewArticle.itemIndex] = {
                          ...items[previewArticle.itemIndex],
                          customContent: val
                        };
                        catResult.items = items;
                        next[previewArticle.categoryIndex] = catResult;
                        
                        setPreviewArticle(prevPreview => prevPreview ? {
                          ...prevPreview,
                          item: { ...prevPreview.item, customContent: val }
                        } : null);

                        return next;
                      });
                    }}
                    className="w-full flex-1 p-3 border border-gray-350 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-550 font-mono text-sm leading-relaxed"
                    placeholder="Write custom markdown content..."
                    style={{ resize: 'none' }}
                  />
                </div>
              </div>
            )}

            {/* Modal Footer */}
            <div className="flex items-center justify-between px-6 py-4 bg-gray-50 border-t border-gray-100 flex-wrap gap-2">
              <a
                href={previewArticle.item.link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-semibold hover:underline bg-transparent border-0 cursor-pointer"
              >
                <ExternalLink size={13} /> Original Source Article
              </a>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPreviewArticle(null)}
                  disabled={results[previewArticle.categoryIndex].status === 'publishing'}
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 font-semibold rounded-lg text-sm border-0 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Close
                </button>
                
                {results[previewArticle.categoryIndex].status === 'published' ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 font-bold text-sm bg-emerald-50 px-3 py-2 rounded-lg">
                    <CheckCircle size={16} /> Published
                  </span>
                ) : (
                  <button
                    onClick={async () => {
                      await publishSingleArticle(previewArticle.categoryIndex);
                    }}
                    disabled={results[previewArticle.categoryIndex].status === 'publishing'}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-sm border-0 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {results[previewArticle.categoryIndex].status === 'publishing' ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Publishing...
                      </>
                    ) : (
                      <>
                        <Zap size={16} /> Publish This Article
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
