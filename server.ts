/**
 * SSR Express server for Lensa Insignia.
 *
 * Development:   npm run dev:ssr
 * Production:    npm run build:ssr && npm run serve
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import http from 'node:http';
import { exec, spawn } from 'node:child_process';
import 'dotenv/config';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
const port = process.env.PORT || 3000;
const SITE_URL = process.env.SITE_URL || 'https://lensainsignia.com';
console.log(`[Server] SITE_URL = ${SITE_URL} (from ${process.env.SITE_URL ? 'env' : 'hardcoded fallback'})`);

async function createServer() {
  const app = express();

  // ── Security Headers & Rate Limiting ──
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://static.cloudflareinsights.com', 'https://fonts.googleapis.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https:', 'http:'],
        connectSrc: ["'self'", 'https://lensainsignia.com', 'https://fonts.googleapis.com'],
        scriptSrcAttr: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later.' },
  });
  app.use('/api/', limiter);
  app.use('/og/', limiter);
  // Share-card images are meant to be embedded by other origins (WhatsApp, Facebook, Telegram, X);
  // helmet's default "same-origin" resource policy would block that.
  app.use('/og/', (_req, res, next) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });


  // ── Supabase Reverse Proxy ──
  // Proxies /rest/v1, /auth/v1, /storage/v1 to the local Supabase instance
  // so external users (via Cloudflare Tunnel) can reach it.
  const SUPABASE_LOCAL = process.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54901';
  const supabaseProxy: express.RequestHandler = async (req, res) => {
    const targetUrl = new URL(req.originalUrl, SUPABASE_LOCAL);
    const skip = new Set(['host', 'connection', 'transfer-encoding', 'keep-alive', 'upgrade', 'content-length']);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (!skip.has(k.toLowerCase()) && typeof v === 'string') headers[k] = v;
    }
    headers['host'] = targetUrl.host;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks);
      const proxyRes = await fetch(targetUrl.toString(), {
        method: req.method,
        headers,
        body: body.length > 0 ? body : undefined,
      });
      res.status(proxyRes.status);
      proxyRes.headers.forEach((v, k) => {
        if (!['transfer-encoding', 'connection', 'content-encoding'].includes(k.toLowerCase())) res.setHeader(k, v);
      });
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-headers', '*');
      res.setHeader('access-control-allow-methods', '*');
      const buf = await proxyRes.arrayBuffer();
      res.end(Buffer.from(buf));
    } catch (err: any) {
      console.error('[Supabase Proxy] Error:', err.message);
      if (!res.headersSent) res.status(502).json({ error: 'Supabase proxy error' });
    }
  };
  // Handle CORS preflight
  app.options(['/rest/v1/*', '/auth/v1/*', '/storage/v1/*', '/realtime/v1/*'], (req, res) => {
    res.set({
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
    }).sendStatus(204);
  });
  app.use(['/rest/v1', '/auth/v1', '/storage/v1', '/realtime/v1'], supabaseProxy);

  // ── Scheduled Article Auto-Publisher ──
  // Every 60 seconds, publish articles whose scheduled_at has passed
  const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  const publishScheduled = async () => {
    try {
      const now = new Date().toISOString();
      const url = `${SUPABASE_LOCAL}/rest/v1/articles?status=eq.scheduled&scheduled_at=lte.${now}&select=id,title`;
      const listRes = await fetch(url, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation',
        },
      });
      if (!listRes.ok) return;
      const due: any[] = await listRes.json();
      if (due.length === 0) return;

      // Bulk update to published
      const patchUrl = `${SUPABASE_LOCAL}/rest/v1/articles?status=eq.scheduled&scheduled_at=lte.${now}`;
      const patchRes = await fetch(patchUrl, {
        method: 'PATCH',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          status: 'published',
          published_at: now,
        }),
      });
      if (patchRes.ok) {
        console.log(`[Scheduler] Auto-published ${due.length} article(s): ${due.map(a => a.title).join(', ')}`);
      }
    } catch (e: any) {
      // Silent fail — scheduler runs in background
      console.warn('[Scheduler] Error:', e.message);
    }
  };
  // Run every 60 seconds
  setInterval(publishScheduled, 60_000);
  // Also run once on startup after a short delay
  setTimeout(publishScheduled, 5_000);

  let vite: any;

  if (!isProduction) {
    // Development: use Vite's dev server as middleware
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
  } else {
    // Production: serve pre-built static files
    const compression = (await import('compression')).default;
    const sirv = (await import('sirv')).default;
    app.use(compression());
    app.use('/assets', sirv(path.resolve(__dirname, 'dist/client/assets'), { extensions: [] }));
    app.use(sirv(path.resolve(__dirname, 'dist/client'), { extensions: [] }));
  }

  /**
   * Placeholder seed articles ("trend-1", "sec-3", "featured-1", …) are thin
   * demo content. Keep them out of both sitemaps so Google is never handed
   * soft-404-grade URLs. They still resolve; they are just not advertised.
   */
  const isPlaceholderSlug = (slug: string | null | undefined): boolean =>
    !!slug && /^(trend|sec|featured)-\d+$/.test(slug);

  /** Robust XML escaping for sitemaps — strips control chars, newlines, tabs */
  function xmlEscape(str: string): string {
    return str
      .replace(/[\x00-\x1F\x7F]/g, ' ')  // strip control chars (newlines, tabs, etc.)
      .replace(/\s+/g, ' ')               // collapse whitespace
      .trim()
      .replace(/[&<>"']/g, (m) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;'
      }[m] || m));
  }

  /** Build a minimal sitemap with static pages only (fallback when DB is unavailable). */
  function buildStaticSitemap(): string {
    const siteUrl = xmlEscape(SITE_URL);
    const CATEGORIES = ['World','Politics','Business','Tech','Science','Health','Sports','Arts','Opinion'];
    const staticPages = ['about','redaksi','ethics','contact','terms','privacy','cookies','accessibility','newsletters','pricelist'];
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    xml += `  <url><loc>${siteUrl}/</loc><priority>1.0</priority><changefreq>hourly</changefreq></url>\n`;
    for (const cat of CATEGORIES) xml += `  <url><loc>${siteUrl}/category/${cat.toLowerCase()}</loc><priority>0.8</priority><changefreq>daily</changefreq></url>\n`;
    for (const page of staticPages) xml += `  <url><loc>${siteUrl}/${page}</loc><priority>0.5</priority><changefreq>monthly</changefreq></url>\n`;
    xml += `</urlset>`;
    return xml;
  }

  // --- OG Image Generator ---
  // Generate social share card images for articles: GET /og/:articleId.png
  const ogCache = new Map<string, { buffer: Buffer; ts: number }>();
  const OG_CACHE_TTL = 3600_000; // 1 hour
  const OG_MAX_CACHE = 100;

  app.get('/og/:articleId.png', async (req, res) => {
    try {
      const { articleId } = req.params;

      // Check cache
      const cached = ogCache.get(articleId);
      if (cached && Date.now() - cached.ts < OG_CACHE_TTL) {
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
        return res.send(cached.buffer);
      }

      // Fetch article from Supabase
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const articleRes = await fetch(
        `${supabaseUrl}/rest/v1/articles?or=(id.eq.${encodeURIComponent(articleId)},slug.eq.${encodeURIComponent(articleId)})&select=title,category,author,date,excerpt,imageUrl`,
        {
          headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`,
          },
        }
      );

      if (!articleRes.ok) return res.status(404).send('Not found');
      const articles: any[] = await articleRes.json();
      if (articles.length === 0) return res.status(404).send('Not found');

      const article = articles[0];
      const title = (article.title || 'Untitled').slice(0, 100);
      const category = (article.category || '').toUpperCase();
      const author = article.author || '';
      const date = article.date || '';
      const rawImageUrl: string | null = article.imageUrl || null;

      // XML-escape for SVG
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

      // Word-wrap title
      const maxCharsPerLine = 32;
      const words = title.split(' ');
      const lines: string[] = [];
      let currentLine = '';
      for (const word of words) {
        if ((currentLine + ' ' + word).trim().length > maxCharsPerLine && currentLine) {
          lines.push(currentLine.trim());
          currentLine = word;
        } else {
          currentLine = currentLine ? currentLine + ' ' + word : word;
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      const titleLines = lines.slice(0, 3);

      const sharpMod = await import('sharp');
      const sharpFn = (sharpMod.default || sharpMod) as any;

      let pngBuffer: Buffer;

      if (rawImageUrl) {
        // Article HAS a cover photo — fetch it and composite text overlay on top
        try {
          const imgController = new AbortController();
          const imgTimeout = setTimeout(() => imgController.abort(), 6000);
          const imgRes = await fetch(rawImageUrl, { signal: imgController.signal });
          clearTimeout(imgTimeout);

          if (!imgRes.ok) throw new Error('Image fetch failed');
          const imgBuffer = Buffer.from(await imgRes.arrayBuffer());

          // Resize photo to 1200×630 (cover crop)
          const photo = await sharpFn(imgBuffer)
            .resize(1200, 630, { fit: 'cover', position: 'centre' })
            .toBuffer();

          // Build text overlay SVG (dark gradient bottom + text)
          const titleSvg = titleLines.map((line, i) =>
            `<text x="80" y="${420 + i * 68}" font-family="Georgia, serif" font-size="58" font-weight="bold" fill="white" filter="url(#shadow)">${esc(line)}</text>`
          ).join('\n');

          const overlaySvg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="black" stop-opacity="0"/>
      <stop offset="45%" stop-color="black" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="black" stop-opacity="0.92"/>
    </linearGradient>
    <filter id="shadow"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="black" flood-opacity="0.8"/></filter>
  </defs>
  <rect width="1200" height="630" fill="url(#grad)"/>
  <rect x="0" y="0" width="1200" height="5" fill="#b91c1c"/>
  ${category ? `<rect x="80" y="60" width="${category.length * 13 + 28}" height="30" rx="3" fill="#b91c1c"/>
  <text x="94" y="81" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="white" letter-spacing="2">${esc(category)}</text>` : ''}
  ${titleSvg}
  <text x="80" y="${420 + titleLines.length * 68 + 18}" font-family="Arial, sans-serif" font-size="22" fill="#cccccc">${esc(author)}${date ? ` · ${esc(date)}` : ''}</text>
  <text x="80" y="610" font-family="Georgia, serif" font-size="22" font-weight="bold" fill="rgba(255,255,255,0.5)">Lensa Insignia</text>
  <rect x="0" y="625" width="1200" height="5" fill="#b91c1c"/>
</svg>`;

          pngBuffer = await sharpFn(photo)
            .composite([{ input: Buffer.from(overlaySvg), blend: 'over' }])
            .png({ quality: 90 })
            .toBuffer();
        } catch {
          // Fallback to text-only card if photo fetch fails
          pngBuffer = await buildTextCard(sharpFn, esc, titleLines, category, author, date);
        }
      } else {
        pngBuffer = await buildTextCard(sharpFn, esc, titleLines, category, author, date);
      }

      // Cache (LRU eviction)
      if (ogCache.size >= OG_MAX_CACHE) {
        const oldestKey = ogCache.keys().next().value;
        if (oldestKey) ogCache.delete(oldestKey);
      }
      ogCache.set(articleId, { buffer: pngBuffer, ts: Date.now() });

      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
      res.send(pngBuffer);
    } catch (err: any) {
      console.error('[OG Image] Error:', err.message);
      res.status(500).send('OG image generation failed');
    }
  });

  // Large share-card photo: GET /og/:articleId.jpg
  // Crops the article's cover photo to 1200×630 (1.91:1) so WhatsApp / Facebook / Telegram
  // render the large preview card instead of a small thumbnail. Kept as a light JPEG (< 300 KB).
  const ogPhotoCache = new Map<string, { buffer: Buffer; ts: number }>();

  app.get('/og/:articleId.jpg', async (req, res) => {
    const { articleId } = req.params;
    const sendJpeg = (buffer: Buffer) => {
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' });
      res.send(buffer);
    };

    const cached = ogPhotoCache.get(articleId);
    if (cached && Date.now() - cached.ts < OG_CACHE_TTL) return sendJpeg(cached.buffer);

    try {
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const articleRes = await fetch(
        `${supabaseUrl}/rest/v1/articles?or=(id.eq.${encodeURIComponent(articleId)},slug.eq.${encodeURIComponent(articleId)})&select=imageUrl`,
        { headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` } }
      );
      if (!articleRes.ok) return res.status(404).send('Not found');
      const articles: any[] = await articleRes.json();
      const rawImageUrl: string | null = articles[0]?.imageUrl || null;
      if (!rawImageUrl) return res.redirect(302, `/og/${encodeURIComponent(articleId)}.png`);

      // Stored URLs are often relative (/storage/v1/...) — resolve against local Supabase.
      const photoUrl = /^https?:\/\//i.test(rawImageUrl)
        ? rawImageUrl
        : `${supabaseUrl}${rawImageUrl.startsWith('/') ? '' : '/'}${rawImageUrl}`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const imgRes = await fetch(photoUrl, { signal: controller.signal });
        clearTimeout(timer);
        if (!imgRes.ok) throw new Error(`Image fetch failed: HTTP ${imgRes.status}`);

        const sharpMod = await import('sharp');
        const sharpFn = (sharpMod.default || sharpMod) as any;
        const jpeg: Buffer = await sharpFn(Buffer.from(await imgRes.arrayBuffer()))
          .resize(1200, 630, { fit: 'cover', position: 'attention' })
          .jpeg({ quality: 82, progressive: false })
          .toBuffer();

        if (ogPhotoCache.size >= OG_MAX_CACHE) {
          const oldestKey = ogPhotoCache.keys().next().value;
          if (oldestKey) ogPhotoCache.delete(oldestKey);
        }
        ogPhotoCache.set(articleId, { buffer: jpeg, ts: Date.now() });
        return sendJpeg(jpeg);
      } catch (err: any) {
        console.error('[OG Photo] Falling back to generated card:', err.message);
        return res.redirect(302, `/og/${encodeURIComponent(articleId)}.png`);
      }
    } catch (err: any) {
      console.error('[OG Photo] Error:', err.message);
      res.status(500).send('OG image generation failed');
    }
  });

  async function resolveGoogleNewsUrl(googleRssUrl: string): Promise<string> {
    const cheerio = await import('cheerio');
    const response = await fetch(googleRssUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch redirect page: HTTP ${response.status}`);
    }
    const html = await response.text();
    const $ = cheerio.load(html);
    
    const data = $('c-wiz[data-p]').attr('data-p');
    if (!data) {
      throw new Error('Could not find c-wiz[data-p] on Google redirect page');
    }
    
    const obj = JSON.parse(data.replace('%.@.', '["garturlreq",'));
    const payload = {
      'f.req': JSON.stringify([[['Fbv4je', JSON.stringify([...obj.slice(0, -6), ...obj.slice(-2)]), 'null', 'generic']]])
    };

    const postResponse = await fetch(
      'https://news.google.com/_/DotsSplashUi/data/batchexecute',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: new URLSearchParams(payload).toString()
      }
    );

    if (!postResponse.ok) {
      throw new Error(`Failed to post to batchexecute: HTTP ${postResponse.status}`);
    }

    const resText = await postResponse.text();
    const cleanText = resText.replace(/^\)\]\}'\s*/, '');
    const arrayString = JSON.parse(cleanText)[0][2];
    const articleUrl = JSON.parse(arrayString)[1];
    return articleUrl;
  }

  // --- DEV ONLY: Google News RSS scraper for Daily Generator ---
  app.get('/api/scrape-news', async (req, res) => {
    const category = (req.query.category as string) || 'world';
    const hl = (req.query.hl as string) || 'en';
    const gl = (req.query.gl as string) || 'US';
    const ceid = (req.query.ceid as string) || 'US:en';

    // Localized search queries per language
    const searchMaps: Record<string, Record<string, string>> = {
      'id': {
        'World': 'berita dunia hari ini',
        'Politics': 'berita politik indonesia',
        'Business': 'berita bisnis ekonomi indonesia',
        'Tech': 'berita teknologi terbaru',
        'Science': 'berita sains penemuan',
        'Health': 'berita kesehatan indonesia',
        'Sports': 'berita olahraga indonesia',
        'Arts': 'berita seni budaya indonesia',
      },
      'ja': {
        'World': '世界ニュース 今日',
        'Politics': '政治ニュース',
        'Business': 'ビジネス 経済ニュース',
        'Tech': 'テクノロジーニュース',
        'Science': '科学ニュース',
        'Health': '健康 医療ニュース',
        'Sports': 'スポーツニュース',
        'Arts': '文化 芸術ニュース',
      },
      'ko': {
        'World': '세계 뉴스 오늘',
        'Politics': '정치 뉴스',
        'Business': '경제 비즈니스 뉴스',
        'Tech': '기술 뉴스',
        'Science': '과학 뉴스',
        'Health': '건강 의료 뉴스',
        'Sports': '스포츠 뉴스',
        'Arts': '문화 예술 뉴스',
      },
      'en': {
        'World': 'world news today',
        'Politics': 'politics news today',
        'Business': 'business economy finance news',
        'Tech': 'technology news today',
        'Science': 'science discovery news',
        'Health': 'health medical news today',
        'Sports': 'sports news today',
        'Arts': 'arts culture entertainment news',
      },
    };
    const categoryMap = searchMaps[hl] || searchMaps['en'];
    const query = categoryMap[category] || category + ' news';
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(rssUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LensaBot/1.0)' }
      });
      clearTimeout(timeout);
      const xml = await response.text();

      // Parse RSS items with regex
      const items: any[] = [];
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(xml)) !== null && items.length < 5) {
        const block = match[1];
        const getTag = (tag: string) => {
          const m = block.match(new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?(.*?)(?:\\]\\]>)?\\s*</${tag}>`, 's'));
          return m ? m[1].trim() : '';
        };
        let title = getTag('title');
        // Google News titles often end with " - Source Name"
        const sourceSep = title.lastIndexOf(' - ');
        const source = sourceSep > 0 ? title.slice(sourceSep + 3) : '';
        if (sourceSep > 0) title = title.slice(0, sourceSep);

        const link = getTag('link');
        const pubDate = getTag('pubDate');
        const description = getTag('description')
          .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
          .replace(/<[^>]+>/g, '').trim();

        if (title) items.push({ title, source, link, pubDate, description, fullContent: '', imageUrl: null });
      }

      // Fetch full article content for each item in parallel
      await Promise.all(items.map(async (item) => {
        if (!item.link) return;
        try {
          // Resolve Google News redirect URL to actual article URL
          let targetUrl = item.link;
          try {
            targetUrl = await resolveGoogleNewsUrl(item.link);
          } catch (err: any) {
            console.warn(`[Scrape] Failed to resolve Google News URL for ${item.link}:`, err.message);
          }

          const artCtrl = new AbortController();
          const artTimeout = setTimeout(() => artCtrl.abort(), 8000);
          const artResp = await fetch(targetUrl, {
            signal: artCtrl.signal,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': `${hl},en;q=0.8`,
            },
            redirect: 'follow',
          });
          clearTimeout(artTimeout);
          const html = await artResp.text();

          // Extract all <p> text, filter out navigation/script noise
          const cheerio = await import('cheerio');
          const $ = cheerio.load(html);
          
          // Remove non-content tags before extracting paragraphs
          $('script, style, nav, header, footer, aside, iframe, form, .ad, .sidebar, .menu, .nav, .advertisement, .social-share, [role="navigation"]').remove();

          const paragraphs: string[] = [];
          $('p').each((_, el) => {
            const pText = $(el).text()
              .replace(/<[^>]+>/g, ' ')
              .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
              .replace(/&nbsp;/g, ' ').replace(/&#\d+;/g, '').replace(/&[a-z]+;/g, '')
              .replace(/\s+/g, ' ').trim();
            
            if (
              pText.length > 60 &&
              !pText.match(/^(function|var |const |let |if \(|window\.|document\.)/) &&
              !pText.includes('{') &&
              !pText.includes('©') &&
              !pText.includes('cookie') &&
              !pText.includes('subscribe') &&
              !pText.includes('advertisement')
            ) {
              paragraphs.push(pText);
            }
          });

          // Extract og:image from the HTML
          let ogImage = $('meta[property="og:image"]').attr('content')
            || $('meta[name="twitter:image"]').attr('content')
            || $('link[rel="image_src"]').attr('href')
            || null;
          
          if (ogImage && !ogImage.startsWith('http://') && !ogImage.startsWith('https://')) {
            try {
              ogImage = new URL(ogImage, targetUrl).href;
            } catch {
              ogImage = null;
            }
          }
          item.imageUrl = ogImage;

          item.fullContent = paragraphs.slice(0, 25).join('\n\n');
        } catch {
          // fullContent stays empty — fallback template will be used
        }
      }));

      res.json({ category, items });
    } catch (err: any) {
      console.error('[Scrape] Failed:', err.message);
      res.json({ category, items: [], error: err.message });
    }
  });

  // --- DEV ONLY: Publish article using service role key (bypasses RLS) ---
  app.post('/api/publish-article', express.json(), async (req, res) => {
    try {
      const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || SUPABASE_KEY;
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      console.log('[publish-article] Using key prefix:', SERVICE_KEY.slice(0, 12));
      const insertRes = await fetch(`${supabaseUrl}/rest/v1/articles`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SERVICE_KEY,
          'Authorization': `Bearer ${SERVICE_KEY}`,
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify(req.body),
      });
      if (!insertRes.ok) {
        const errText = await insertRes.text();
        console.error('[publish-article] Supabase error:', errText);
        return res.status(400).json({ error: errText });
      }
      res.json({ success: true });
    } catch (err: any) {
      console.error('[publish-article] Error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // --- Article search endpoint ---
  // Client-side filtering in App.tsx only sees the handful of articles SSR'd into the
  // current page, so older articles were unreachable from the homepage search box.
  // This endpoint queries Supabase directly and returns matches across all published
  // articles. Uses the REST API (same pattern as the sitemap handlers).
  app.get('/api/search', async (req, res) => {
    const rawQuery = String(req.query.q || '').trim();
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '50'), 10) || 50, 1), 100);

    if (!rawQuery) {
      return res.json({ articles: [], total: 0, query: '' });
    }

    // Strip PostgREST filter metacharacters that would break the or()/ilike() expression.
    const terms = rawQuery
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.replace(/[,()*%\\'"]/g, ''))
      .filter((t) => t.length >= 2)
      .slice(0, 6);

    if (terms.length === 0) {
      return res.json({ articles: [], total: 0, query: rawQuery });
    }

    try {
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const searchableColumns = ['title', 'subtitle', 'excerpt', 'category', 'author', 'contentStr'];

      // Build an OR of ILIKE clauses: every term must match at least one column.
      const orClause = terms
        .map((term) => searchableColumns.map((col) => `${col}.ilike.*${term}*`).join(','))
        .map((group) => `or(${group})`)
        .join(',');

      const searchRes = await fetch(
        `${supabaseUrl}/rest/v1/articles?status=eq.published&select=*&order=createdAt.desc&limit=${limit}&or=(${orClause})`,
        { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
      );

      if (!searchRes.ok) {
        const errText = await searchRes.text();
        console.error('[search] Supabase error:', searchRes.status, errText);
        return res.status(200).json({ articles: [], total: 0, query: rawQuery, error: 'search_unavailable' });
      }

      const rows: any[] = await searchRes.json();

      // Re-score in JS so phrase matches and title hits rank above body hits —
      // the DB filter alone cannot express relevance ordering.
      const phrase = rawQuery.toLowerCase();
      const scored = rows.map((a) => {
        let score = 0;
        const titleCat = `${a.title || ''} ${a.subtitle || ''} ${a.category || ''} ${a.author || ''}`.toLowerCase();
        const body = `${a.excerpt || ''} ${a.contentStr || ''}`.toLowerCase();

        if (titleCat.includes(phrase)) score += 50;
        if (body.includes(phrase)) score += 20;
        for (const term of terms) {
          if (titleCat.includes(term)) score += 10;
          else if (body.includes(term)) score += 2;
        }
        return { article: a, score };
      });

      scored.sort((x, y) => y.score - x.score);

      res
        .setHeader('Cache-Control', 'public, max-age=60')
        .json({ articles: scored.map((s) => s.article), total: scored.length, query: rawQuery });
    } catch (e: any) {
      console.error('[search] Failed:', e.message);
      res.status(200).json({ articles: [], total: 0, query: rawQuery, error: 'search_failed' });
    }
  });

  // --- DEV ONLY: Fetch og:image from a URL ---
  app.get('/api/fetch-og-image', async (req, res) => {
    const url = req.query.url as string;
    if (!url) return res.json({ image: null });
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const r = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LensaBot/1.0)' },
        redirect: 'follow',
      });
      clearTimeout(timeout);
      const html = await r.text();
      const ogMatch = html.match(/<meta\s+(?:property|name)=["']og:image["']\s+content=["']([^"']+)["']/i)
        || html.match(/<meta\s+content=["']([^"']+)["']\s+(?:property|name)=["']og:image["']/i);
      res.json({ image: ogMatch ? ogMatch[1] : null });
    } catch {
      res.json({ image: null });
    }
  });

  // --- Proxy external image for canvas export (prevents CORS canvas taint) ---
  app.get('/api/proxy-image', async (req, res) => {
    const imageUrl = req.query.url as string;
    if (!imageUrl) return res.status(400).send('Missing url');
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(imageUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
      });
      clearTimeout(timeout);
      if (!response.ok) return res.status(response.status).send('Failed to fetch image');
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const arrayBuffer = await response.arrayBuffer();
      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(500).send('Proxy error');
    }
  });

  // --- News Sitemap endpoint (Google News) — articles from last 5 days ---
  // Google News requires articles published within 2 days to appear in News results,
  // but we use a 5-day window to ensure the sitemap is never empty when crawled.
  app.get('/news-sitemap.xml', async (_req, res) => {
    const xmlHeader = 'application/xml; charset=UTF-8';
    const emptyNews = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n</urlset>`;
    try {
      const supabaseUrl = process.env.VITE_SUPABASE_URL;
      const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

      if (!supabaseUrl || !supabaseKey) {
        res.setHeader('Content-Type', xmlHeader).status(200).send(emptyNews);
        return;
      }

      const { createClient } = await import('@supabase/supabase-js');
      const supabase = createClient(supabaseUrl, supabaseKey);

      // Google News only accepts articles from the last 2 days. Serving older
      // entries makes the sitemap non-compliant, so keep the window at 48h.
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

      const { data: articles, error } = await supabase
        .from('articles')
        .select('id, slug, title, "createdAt"')
        .eq('status', 'published')
        .gte('createdAt', twoDaysAgo)
        .order('createdAt', { ascending: false })
        .limit(1000);

      if (error) throw error;

      const siteUrl = SITE_URL;

      let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
      xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n`;
      xml += `        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n`;

      if (articles && articles.length > 0) {
        for (const article of articles) {
          if (isPlaceholderSlug(article.slug)) continue;
          // Google News requires W3C Datetime (ISO 8601) for publication_date
          const pubDate = article.createdAt
            ? new Date(article.createdAt).toISOString()
            : new Date().toISOString();
          const escapedTitle = xmlEscape(article.title || '');
          const articleSlug = xmlEscape(article.slug || article.id);

          xml += `  <url>\n`;
          xml += `    <loc>${xmlEscape(siteUrl)}/article/${articleSlug}</loc>\n`;
          xml += `    <news:news>\n`;
          xml += `      <news:publication>\n`;
          xml += `        <news:name>Lensa Insignia</news:name>\n`;
          xml += `        <news:language>id</news:language>\n`;
          xml += `      </news:publication>\n`;
          xml += `      <news:publication_date>${pubDate}</news:publication_date>\n`;
          xml += `      <news:title>${escapedTitle}</news:title>\n`;
          xml += `    </news:news>\n`;
          xml += `  </url>\n`;
        }
      }

      xml += `</urlset>`;

      console.log(`[News Sitemap] Serving ${articles?.length ?? 0} articles (48h window)`);
      res
        .setHeader('Content-Type', xmlHeader)
        .setHeader('Cache-Control', 'public, max-age=900') // 15-min cache
        .send(xml);
    } catch (e) {
      console.error('[News Sitemap] Failed to generate:', e);
      res.setHeader('Content-Type', xmlHeader).status(200).send(emptyNews);
    }
  });

  // --- Sitemap endpoint (SEO) ---
  app.get('/sitemap.xml', async (_req, res) => {
    try {
      const supabaseUrl = process.env.VITE_SUPABASE_URL;
      const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

      if (!supabaseUrl || !supabaseKey) {
        res.header('Content-Type', 'application/xml').send(buildStaticSitemap());
        return;
      }

      const { createClient } = await import('@supabase/supabase-js');
      const supabase = createClient(supabaseUrl, supabaseKey);

      const { data: articles } = await supabase
        .from('articles')
        .select('id, slug, title, "createdAt", "updatedAt"')
        .eq('status', 'published')
        .order('createdAt', { ascending: false });

      const siteUrl = SITE_URL;

      let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
      xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

      xml += `  <url><loc>${xmlEscape(siteUrl)}/</loc><priority>1.0</priority><changefreq>hourly</changefreq></url>\n`;

      const CATEGORIES = ['World','Politics','Business','Tech','Science','Health','Sports','Arts','Opinion'];
      for (const cat of CATEGORIES) {
        xml += `  <url><loc>${xmlEscape(siteUrl)}/category/${cat.toLowerCase()}</loc><priority>0.8</priority><changefreq>daily</changefreq></url>\n`;
      }

      const staticPages = ['about','redaksi','ethics','contact','terms','privacy','cookies','accessibility','newsletters','pricelist'];
      for (const page of staticPages) {
        xml += `  <url><loc>${xmlEscape(siteUrl)}/${page}</loc><priority>0.5</priority><changefreq>monthly</changefreq></url>\n`;
      }

      if (articles && articles.length > 0) {
        for (const article of articles) {
          // Skip placeholder seed content — thin pages must not be advertised.
          if (isPlaceholderSlug(article.slug)) continue;
          // Use the most recent timestamp (updatedAt > createdAt) for lastmod
          const lastmodRaw = article.updatedAt || article.createdAt;
          const lastmod = lastmodRaw ? new Date(lastmodRaw).toISOString() : '';
          const articleSlug = xmlEscape(article.slug || article.id);
          xml += `  <url>\n    <loc>${xmlEscape(siteUrl)}/article/${articleSlug}</loc>\n    <priority>0.9</priority>\n    <changefreq>weekly</changefreq>\n`;
          if (lastmod) xml += `    <lastmod>${lastmod}</lastmod>\n`;
          xml += `  </url>\n`;
        }
      }

      xml += `</urlset>`;
      res.header('Content-Type', 'application/xml').send(xml);
    } catch (e) {
      console.error('[Sitemap] Failed to generate:', e);
      res.header('Content-Type', 'application/xml').status(200).send(buildStaticSitemap());
    }
  });

  // ═══════════════════════════════════════════════════════════
  // StockFinder AI — API Endpoints
  // ═══════════════════════════════════════════════════════════

  /** SHA-256 hash helper for API key comparison */
  const hashKey = async (key: string): Promise<string> => {
    const { createHash } = await import('node:crypto');
    return createHash('sha256').update(key).digest('hex');
  };

  /** Validate an API key and return its record + daily usage */
  const validateStockfinderKey = async (apiKey: string) => {
    const { createClient } = await import('@supabase/supabase-js');
    const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
    const supabase = createClient(supabaseUrl, SUPABASE_KEY);

    const keyHash = await hashKey(apiKey);
    const { data: keyRow } = await supabase
      .from('stockfinder_api_keys')
      .select('*')
      .eq('key_hash', keyHash)
      .eq('is_active', true)
      .single();

    if (!keyRow) return null;

    // Check expiry
    if (keyRow.expires_at && new Date(keyRow.expires_at) < new Date()) return null;

    // Count today's usage
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const { count } = await supabase
      .from('stockfinder_usage_logs')
      .select('id', { count: 'exact', head: true })
      .eq('key_id', keyRow.id)
      .gte('created_at', todayStart.toISOString());

    const usedToday = count || 0;
    return { ...keyRow, usedToday, remainingToday: Math.max(0, keyRow.daily_limit - usedToday) };
  };

  // --- POST /api/stockfinder/validate-key ---
  app.post('/api/stockfinder/validate-key', express.json(), async (req, res) => {
    try {
      const { apiKey } = req.body;
      if (!apiKey) return res.json({ valid: false });

      const keyData = await validateStockfinderKey(apiKey);
      if (!keyData) return res.json({ valid: false });

      res.json({
        valid: true,
        label: keyData.label || '',
        remainingToday: keyData.remainingToday,
        dailyLimit: keyData.daily_limit,
      });
    } catch (err: any) {
      console.error('[StockFinder] validate-key error:', err.message);
      res.status(500).json({ valid: false, error: 'Validation failed' });
    }
  });

  // --- POST /api/stockfinder/analyze ---
  app.post('/api/stockfinder/analyze', express.json(), async (req, res) => {
    const startTime = Date.now();
    try {
      const { url: articleUrl, apiKey } = req.body;
      if (!articleUrl || !apiKey) {
        return res.status(400).json({ error: 'Missing url or apiKey' });
      }

      // 1. Validate API key
      const keyData = await validateStockfinderKey(apiKey);
      if (!keyData) {
        return res.status(401).json({ error: 'Invalid or expired API key' });
      }
      if (keyData.remainingToday <= 0) {
        return res.status(429).json({ error: `Daily limit reached (${keyData.daily_limit}/day). Try again tomorrow.` });
      }

      // 2. Check Gemini API key
      const geminiKey = process.env.GEMINI_API_KEY;
      if (!geminiKey) {
        return res.status(500).json({ error: 'Gemini API key not configured on server' });
      }

      // 3. Scrape article content
      console.log(`[StockFinder] Scraping: ${articleUrl}`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const fetchRes = await fetch(articleUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StockFinderAI/1.0)' },
        redirect: 'follow',
      });
      clearTimeout(timeout);

      if (!fetchRes.ok) {
        return res.status(400).json({ error: `Could not fetch article (HTTP ${fetchRes.status})` });
      }

      const html = await fetchRes.text();
      const cheerio = await import('cheerio');
      const $ = cheerio.load(html);

      // Remove non-content elements
      $('script, style, nav, header, footer, aside, iframe, form, .ad, .sidebar, .menu, .nav, .advertisement, .social-share, [role="navigation"], [role="banner"], [role="contentinfo"]').remove();

      // Extract title
      const articleTitle = $('h1').first().text().trim()
        || $('meta[property="og:title"]').attr('content')
        || $('title').text().trim()
        || 'Untitled';

      // Extract main text
      let articleText = '';
      $('article, [role="main"], .post-content, .article-body, .entry-content, .content, main').each((_, el) => {
        articleText += $(el).text() + '\n';
      });
      if (!articleText.trim()) {
        // Fallback: grab all <p> text
        $('p').each((_, el) => {
          articleText += $(el).text() + '\n';
        });
      }

      articleText = articleText.replace(/\s+/g, ' ').trim();
      if (articleText.length < 50) {
        return res.status(400).json({ error: 'Could not extract enough content from the article. The page might be JavaScript-rendered or blocked.' });
      }

      // Truncate to ~4000 chars for Gemini input
      const truncatedText = articleText.slice(0, 4000);

      // 4. Call Gemini AI
      console.log(`[StockFinder] Calling Gemini (text length: ${truncatedText.length})`);
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey: geminiKey });

      const prompt = `You are a professional Photo Editor for a major publication. Analyze this article and suggest stock photos.

Article Title: ${articleTitle}
Article Text: ${truncatedText}

Provide your response as valid JSON with this exact structure (no markdown, no code fences):
{
  "summary": "A 2-3 sentence summary capturing the core topic and mood",
  "concepts": [
    {
      "idea": "Specific visual concept (e.g., 'A lone entrepreneur working at a laptop in a dimly lit coffee shop at night')",
      "whyItWorks": "Editorial/psychological reasoning for why this image strengthens the article",
      "searchQuery": "2-4 specific English keywords optimized for stock photo search engines"
    }
  ]
}

Rules:
- Generate 3-6 concepts, from most to least relevant
- Each "idea" must be vivid, specific, and cinematic — never generic
- Each "searchQuery" must be 2-4 English words that would return the best results on Unsplash/Pexels
- Each "whyItWorks" should explain the visual-editorial connection
- Respond ONLY with the JSON object, nothing else`;

      const geminiRes = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });

      // Parse Gemini response
      let responseText = geminiRes.text || '';
      // Strip code fences if present
      responseText = responseText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

      let parsed;
      try {
        parsed = JSON.parse(responseText);
      } catch {
        console.error('[StockFinder] Failed to parse Gemini response:', responseText.slice(0, 500));
        return res.status(500).json({ error: 'AI returned an invalid response. Please try again.' });
      }

      // 5. Log usage
      const { createClient } = await import('@supabase/supabase-js');
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const supabase = createClient(supabaseUrl, SUPABASE_KEY);

      await supabase.from('stockfinder_usage_logs').insert({
        key_id: keyData.id,
        url_analyzed: articleUrl,
        article_title: articleTitle.slice(0, 255),
        concepts_count: parsed.concepts?.length || 0,
        processing_time_ms: Date.now() - startTime,
      });

      // Update total_uses and last_used_at
      await supabase.from('stockfinder_api_keys').update({
        total_uses: (keyData.total_uses || 0) + 1,
        last_used_at: new Date().toISOString(),
      }).eq('id', keyData.id);

      console.log(`[StockFinder] Analysis complete in ${Date.now() - startTime}ms — ${parsed.concepts?.length || 0} concepts`);

      res.json({
        summary: parsed.summary || '',
        concepts: parsed.concepts || [],
        articleTitle,
      });
    } catch (err: any) {
      console.error('[StockFinder] analyze error:', err.message);
      if (err.name === 'AbortError') {
        return res.status(408).json({ error: 'Article fetch timed out (15s). The site may be too slow or blocking scrapers.' });
      }
      res.status(500).json({ error: err.message || 'Analysis failed' });
    }
  });

  // --- StockFinder Admin: API Key Management ---
  // GET: list all keys | POST: create key | DELETE: revoke key
  app.get('/api/stockfinder/admin/keys', async (req, res) => {
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const supabase = createClient(supabaseUrl, SUPABASE_KEY);

      const { data: keys, error } = await supabase
        .from('stockfinder_api_keys')
        .select('id, key_prefix, label, is_active, daily_limit, total_uses, created_at, expires_at, last_used_at')
        .order('created_at', { ascending: false });

      if (error) throw error;
      res.json({ keys: keys || [] });
    } catch (err: any) {
      console.error('[StockFinder Admin] list keys error:', err.message);
      res.status(500).json({ error: 'Failed to list keys' });
    }
  });

  app.post('/api/stockfinder/admin/keys', express.json(), async (req, res) => {
    try {
      const { label, dailyLimit = 20, expiresAt } = req.body;
      const { randomBytes, createHash } = await import('node:crypto');

      // Generate a secure API key: sf_live_<32 random hex chars>
      const rawKey = `sf_live_${randomBytes(16).toString('hex')}`;
      const keyHash = createHash('sha256').update(rawKey).digest('hex');
      const keyPrefix = rawKey.slice(0, 12) + '...';

      const { createClient } = await import('@supabase/supabase-js');
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const supabase = createClient(supabaseUrl, SUPABASE_KEY);

      const { data, error } = await supabase.from('stockfinder_api_keys').insert({
        key_hash: keyHash,
        key_prefix: keyPrefix,
        label: label || '',
        daily_limit: dailyLimit,
        expires_at: expiresAt || null,
      }).select().single();

      if (error) throw error;

      // Return the full key ONLY this one time
      res.json({ key: rawKey, keyPrefix, id: data.id });
    } catch (err: any) {
      console.error('[StockFinder Admin] create key error:', err.message);
      res.status(500).json({ error: 'Failed to create key' });
    }
  });

  app.delete('/api/stockfinder/admin/keys/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const { createClient } = await import('@supabase/supabase-js');
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const supabase = createClient(supabaseUrl, SUPABASE_KEY);

      const { error } = await supabase
        .from('stockfinder_api_keys')
        .update({ is_active: false })
        .eq('id', id);

      if (error) throw error;
      res.json({ success: true });
    } catch (err: any) {
      console.error('[StockFinder Admin] revoke key error:', err.message);
      res.status(500).json({ error: 'Failed to revoke key' });
    }
  });

  app.patch('/api/stockfinder/admin/keys/:id', express.json(), async (req, res) => {
    try {
      const { id } = req.params;
      const { is_active, daily_limit, label } = req.body;
      const { createClient } = await import('@supabase/supabase-js');
      const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
      const supabase = createClient(supabaseUrl, SUPABASE_KEY);

      const updates: any = {};
      if (typeof is_active === 'boolean') updates.is_active = is_active;
      if (typeof daily_limit === 'number') updates.daily_limit = daily_limit;
      if (typeof label === 'string') updates.label = label;

      const { error } = await supabase
        .from('stockfinder_api_keys')
        .update(updates)
        .eq('id', id);

      if (error) throw error;
      res.json({ success: true });
    } catch (err: any) {
      console.error('[StockFinder Admin] update key error:', err.message);
      res.status(500).json({ error: 'Failed to update key' });
    }
  });

  // --- Manual Database Backup Endpoints ---
  app.post('/api/backup/trigger', async (req, res) => {
    const BACKUP_DIR = path.join(__dirname, 'backups');
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }

    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    const timestamp = `${year}${month}${day}-${hours}${minutes}${seconds}`;
    const backupFilename = `backup-${timestamp}.sql`;
    const backupFile = path.join(BACKUP_DIR, backupFilename);

    console.log(`[Backup System] Manual backup triggered via web panel. Saving to ${backupFilename}...`);

    // Check if docker container is active
    const check = spawn('docker', ['ps', '-q', '-f', 'name=supabase_db_lin']);
    let checkOutput = '';
    check.stdout.on('data', (data) => { checkOutput += data.toString(); });

    check.on('close', (checkCode) => {
      if (checkCode !== 0 || !checkOutput.trim()) {
        console.error(`[Backup System] Manual backup failed: Docker container 'supabase_db_lin' is not running.`);
        return res.status(500).json({ error: "Docker container 'supabase_db_lin' is not running." });
      }

      // Stream pg_dump to file
      const fileStream = fs.createWriteStream(backupFile);
      const pgDump = spawn('docker', ['exec', '-i', 'supabase_db_lin', 'pg_dump', '-U', 'postgres', '-d', 'postgres']);

      pgDump.stdout.pipe(fileStream);

      let stderr = '';
      pgDump.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      pgDump.on('close', (code) => {
        fileStream.close();
        if (code !== 0) {
          console.error(`[Backup System] Manual backup failed with exit code ${code}. Stderr: ${stderr.trim()}`);
          if (fs.existsSync(backupFile)) {
            fs.unlinkSync(backupFile);
          }
          return res.status(500).json({ error: `pg_dump failed with exit code ${code}`, stderr });
        }

        try {
          if (fs.existsSync(backupFile)) {
            const stats = fs.statSync(backupFile);
            if (stats.size > 0) {
              console.log(`[Backup System] Manual backup completed successfully: ${backupFilename} (${stats.size} bytes)`);
              
              // Clean old backups (> 30)
              const files = fs.readdirSync(BACKUP_DIR)
                .filter(f => f.startsWith('backup-') && f.endsWith('.sql'))
                .map(f => {
                  const filePath = path.join(BACKUP_DIR, f);
                  return {
                    name: f,
                    path: filePath,
                    time: fs.statSync(filePath).mtime.getTime()
                  };
                })
                .sort((a, b) => b.time - a.time);

              if (files.length > 30) {
                console.log(`[Backup System] Found ${files.length} backups. Cleaning up older ones...`);
                for (let i = 30; i < files.length; i++) {
                  fs.unlinkSync(files[i].path);
                  console.log(`[Backup System] Deleted old backup file: ${files[i].name}`);
                }
              }

              res.json({ success: true, filename: backupFilename, size: stats.size });
            } else {
              console.error(`[Backup System] Backup file was created but is empty (0 bytes).`);
              fs.unlinkSync(backupFile);
              res.status(500).json({ error: 'Backup file was created but is empty.' });
            }
          } else {
            console.error(`[Backup System] Backup file was not created.`);
            res.status(500).json({ error: 'Backup file was not created.' });
          }
        } catch (err: any) {
          console.error(`[Backup System] Error checking backup file: ${err.message}`);
          res.status(500).json({ error: err.message });
        }
      });
    });
  });

  app.get('/api/backup/list', async (req, res) => {
    try {
      const BACKUP_DIR = path.join(__dirname, 'backups');
      if (!fs.existsSync(BACKUP_DIR)) {
        return res.json({ backups: [] });
      }
      const files = fs.readdirSync(BACKUP_DIR)
        .filter(f => f.startsWith('backup-') && f.endsWith('.sql'))
        .map(f => {
          const filePath = path.join(BACKUP_DIR, f);
          const stats = fs.statSync(filePath);
          return {
            name: f,
            size: stats.size,
            createdAt: stats.mtime.toISOString(),
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      res.json({ backups: files });
    } catch (err: any) {
      console.error('[Backup System] Failed to list backups:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/backup/download/:filename', async (req, res) => {
    try {
      const { filename } = req.params;
      // Safety check: only allow alphanumeric, hyphen, underscore, and .sql extensions
      if (!/^[a-zA-Z0-9_-]+\.sql$/.test(filename)) {
        return res.status(400).send('Invalid filename format');
      }

      const filePath = path.join(__dirname, 'backups', filename);
      if (fs.existsSync(filePath)) {
        res.download(filePath);
      } else {
        res.status(404).send('File not found');
      }
    } catch (err: any) {
      console.error('[Backup System] Download failed:', err.message);
      res.status(500).send('Download failed');
    }
  });

  // Catch-all: SSR render for every HTML request
  app.use('*', async (req, res) => {
    const url = req.originalUrl;
    const start = Date.now();
    console.log(`[SSR] Starting render for: ${url}`);

    // --- Simple 404 Detection Logic ---
    const CATEGORIES = ['world','politics','business','tech','science','health','sports','arts','opinion'];
    const staticPages = ['about','redaksi','ethics','contact','terms','privacy','cookies','accessibility','newsletters','pricelist'];
    const authPages = ['login','register','profile','become-writer','dashboard','admin','saved'];
    
    const isRoot = url === '/';
    const isCategory = url.startsWith('/category/') && CATEGORIES.includes(url.split('/')[2]);
    const isArticle = url.startsWith('/article/'); // Dynamic, assume valid pattern for now
    const isAuthor = url.startsWith('/author/');   // Author profile pages
    const isStatic = staticPages.includes(url.slice(1));
    const isAuth = authPages.includes(url.slice(1));

    const isTools = url.startsWith('/tools/');
    const isValidRoute = isRoot || isCategory || isArticle || isAuthor || isStatic || isAuth || isTools;

    try {
      let template: string;
      let render: (url: string) => Promise<{ html: string; helmetContext: any; initialData: string; is404?: boolean }>;

      if (!isProduction) {
        template = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        render = (await vite.ssrLoadModule('/src/entry-server.tsx')).render;
      } else {
        const clientTemplatePath = fs.existsSync(path.resolve(__dirname, 'dist/client/index.html'))
          ? path.resolve(__dirname, 'dist/client/index.html')
          : path.resolve(__dirname, 'dist/index.html');
        template = fs.readFileSync(clientTemplatePath, 'utf-8');
        render = (await import(pathToFileURL(path.resolve(__dirname, 'dist/server/entry-server.js')).href)).render;
      }

      console.log(`[SSR] Template & Render module ready: ${Date.now() - start}ms`);
      const renderResult = await render(url);
      const { html: appHtml, helmetContext, initialData, is404 } = renderResult;
      console.log(`[SSR] RenderToString complete: ${Date.now() - start}ms`);

      // Old/short article links (slug without its trailing suffix, e.g. "...-indonesia" instead of
      // "...-indonesia-fuaada") 404 — redirect them to the real slug when exactly one article matches.
      if (is404 && isArticle) {
        const [pathOnly, query = ''] = url.split('?');
        const requested = decodeURIComponent(pathOnly.split('/')[2] || '');
        if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requested)) {
          try {
            const supabaseUrl = process.env.VITE_SUPABASE_URL || SUPABASE_LOCAL;
            const lookup = await fetch(
              `${supabaseUrl}/rest/v1/articles?slug=like.${requested}-*&status=eq.published&select=slug&order=createdAt.desc&limit=2`,
              { headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` } }
            );
            const matches: { slug: string }[] = lookup.ok ? await lookup.json() : [];
            if (matches.length === 1 && matches[0].slug) {
              console.log(`[SSR] Redirecting ${requested} -> ${matches[0].slug}`);
              return res.redirect(301, `/article/${matches[0].slug}${query ? `?${query}` : ''}`);
            }
          } catch (err: any) {
            console.warn('[SSR] Slug redirect lookup failed:', err.message);
          }
        }
      }

      // Build the inline script that seeds client-side state with SSR data
      const initialDataScript = `<script>window.__INITIAL_ARTICLES__ = ${initialData};</script>`;

      // Inject Helmet tags into <head>, replacing static title/meta placeholders
      let finalHtml = template;
      if (helmetContext) {
        const { title, meta, link, script } = helmetContext;
        const helmetTags = [
          title?.toString() ?? '',
          meta?.toString() ?? '',
          link?.toString() ?? '',
          script?.toString() ?? '',
        ].filter(Boolean).join('\n    ');

        // Strip static Open Graph / Twitter fallback tags when SSR React Helmet generates dynamic article tags
        if (meta?.toString().includes('og:image')) {
          // Only strip static tags that are NOT already SSR-injected (SSR tags carry data-rh="true")
          finalHtml = finalHtml
            .replace(/<meta (?!data-rh)[^>]*property="og:[^">]+"[^>]*\/?>/gi, '')
            .replace(/<meta (?!data-rh)[^>]*name="twitter:[^">]+"[^>]*\/?>/gi, '')
            // Static <meta name="description"> duplicates Helmet's per-page one.
            .replace(/<meta (?!data-rh)[^>]*name="description"[^>]*\/?>/gi, '');
        }

        finalHtml = finalHtml
          .replace(/<title>.*?<\/title>/i, helmetTags)
          .replace('<!--app-html-->', appHtml)
          .replace('</head>', `  ${initialDataScript}\n  </head>`);
      } else {
        finalHtml = finalHtml
          .replace('<!--app-html-->', appHtml)
          .replace('</head>', `  ${initialDataScript}\n  </head>`);
      }

      const duration = Date.now() - start;
      console.log(`[SSR] Total render time: ${duration}ms`);
      // Return 404 status if the route is invalid or the article was not found
      const finalStatus = is404 ? 404 : (isValidRoute ? 200 : 404);
      res.status(finalStatus).set({ 'Content-Type': 'text/html' }).end(finalHtml);
    } catch (e: any) {
      if (!isProduction) vite?.ssrFixStacktrace(e);
      console.error(e.stack);
      res.status(500).end(e.stack);
    }
  });

  app.listen(port, () => {
    console.log(`\n🚀 Lensa Insignia SSR running at http://localhost:${port}`);
    console.log(`   Mode: ${isProduction ? 'production' : 'development'}\n`);
  });
}

async function buildTextCard(
  sharpFn: any,
  esc: (s: string) => string,
  titleLines: string[],
  category: string,
  author: string,
  date: string,
): Promise<Buffer> {
  const titleSvg = titleLines.map((line, i) =>
    `<text x="80" y="${260 + i * 70}" font-family="Georgia, serif" font-size="56" font-weight="bold" fill="white">${esc(line)}</text>`
  ).join('\n');

  const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#0f0f0f"/>
  <rect x="0" y="0" width="1200" height="6" fill="#b91c1c"/>
  ${category ? `<rect x="80" y="80" width="${category.length * 14 + 32}" height="34" rx="4" fill="#b91c1c"/>
  <text x="96" y="103" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="white" letter-spacing="2">${esc(category)}</text>` : ''}
  ${titleSvg}
  <rect x="80" y="${280 + titleLines.length * 70}" width="60" height="3" rx="1" fill="#b91c1c"/>
  <text x="80" y="${330 + titleLines.length * 70}" font-family="Arial, sans-serif" font-size="22" fill="#a0a0a0">${esc(author)}${date ? ` · ${esc(date)}` : ''}</text>
  <text x="80" y="580" font-family="Georgia, serif" font-size="28" font-weight="bold" fill="#555">Lensa Insignia</text>
  <text x="1120" y="580" font-family="Arial, sans-serif" font-size="14" fill="#444" text-anchor="end">lensainsignia.com</text>
  <rect x="0" y="624" width="1200" height="6" fill="#b91c1c"/>
</svg>`;
  return sharpFn(Buffer.from(svg)).png({ quality: 90 }).toBuffer();
}

createServer();
