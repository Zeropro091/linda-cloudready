import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';


// ── SSR Bridge (temporary): dev server proxies HTML requests to production SSR on :3003 ──
function ssrBridgePlugin(): Plugin {
  return {
    name: 'ssr-bridge',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url ?? '';
        const accept = String(req.headers['accept'] ?? '');
        // Production-built bundles are hashed and only exist on the prod server (:3003),
        // never in Vite's dev module graph — these must be bridged too, or the HTML
        // bridged below loads fine but its <script>/<link> tags 404 and the page never hydrates.
        const isAsset = url.startsWith('/assets/');
        const isBot = /bot|facebookexternalhit|whatsapp|telegram|twitterbot|slackbot|discord/i.test(String(req.headers['user-agent'] ?? ''));
        const wantsHtml = req.method === 'GET' && (accept.includes('text/html') || isBot || (!accept.includes('*/*') && !accept));
        const skip = url.startsWith('/@') || url.startsWith('/src/') || url.startsWith('/node_modules/') || url.startsWith('/api/') || url.startsWith('/rest/') || url.startsWith('/auth/') || url.startsWith('/storage/');
        if (!isAsset && (!wantsHtml || skip)) return next();
        try {
          const upstream = await fetch('http://127.0.0.1:3003' + url, {
            headers: { 'User-Agent': String(req.headers['user-agent'] ?? 'Mozilla/5.0'), Accept: accept },
          });
          const body = Buffer.from(await upstream.arrayBuffer());
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? (isAsset ? 'application/octet-stream' : 'text/html; charset=utf-8'));
          res.setHeader('Cache-Control', isAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
          res.end(body);
        } catch {
          next();
        }
      });
    },
  };
}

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
  
  const obj = JSON.parse(data!.replace('%.@.', '["garturlreq",'));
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

function devApiPlugin(env: Record<string, string>): Plugin {
  return {
    name: 'dev-api',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const reqUrl = req.url ?? '';

        // POST /api/publish-article — uses service role key to bypass RLS
        if (req.method === 'POST' && reqUrl.startsWith('/api/publish-article')) {
          let body = '';
          req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
          req.on('end', async () => {
            try {
              const supabaseUrl = env.VITE_SUPABASE_URL || 'http://127.0.0.1:54901';
              const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY;
              const insertRes = await fetch(`${supabaseUrl}/rest/v1/articles`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'apikey': serviceKey,
                  'Authorization': `Bearer ${serviceKey}`,
                  'Prefer': 'return=minimal',
                },
                body,
              });
              if (!insertRes.ok) {
                const errText = await insertRes.text();
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: errText }));
              } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
              }
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err.message }));
            }
          });
          return;
        }

        // GET /api/scrape-news — fetch Google News RSS
        if (req.method === 'GET' && reqUrl.startsWith('/api/scrape-news')) {
          const url = new URL(reqUrl, 'http://localhost');
          const category = url.searchParams.get('category') || 'World';
          const hl = url.searchParams.get('hl') || 'en';
          const gl = url.searchParams.get('gl') || 'US';
          const ceid = url.searchParams.get('ceid') || 'US:en';

          const searchMaps: Record<string, Record<string, string>> = {
            'id': { World:'berita dunia hari ini', Politics:'berita politik indonesia', Business:'berita bisnis ekonomi indonesia', Tech:'berita teknologi terbaru', Science:'berita sains penemuan', Health:'berita kesehatan indonesia', Sports:'berita olahraga indonesia', Arts:'berita seni budaya indonesia' },
            'ja': { World:'世界ニュース 今日', Politics:'政治ニュース', Business:'ビジネス 経済ニュース', Tech:'テクノロジーニュース', Science:'科学ニュース', Health:'健康 医療ニュース', Sports:'スポーツニュース', Arts:'文化 芸術ニュース' },
            'ko': { World:'세계 뉴스 오늘', Politics:'정치 뉴스', Business:'경제 비즈니스 뉴스', Tech:'기술 뉴스', Science:'과학 뉴스', Health:'건강 의료 뉴스', Sports:'스포츠 뉴스', Arts:'문화 예술 뉴스' },
            'en': { World:'world news today', Politics:'politics news today', Business:'business economy finance news', Tech:'technology news today', Science:'science discovery news', Health:'health medical news today', Sports:'sports news today', Arts:'arts culture entertainment news' },
          };
          const categoryMap = searchMaps[hl] ?? searchMaps['en'];
          const query = categoryMap[category] ?? category + ' news';
          const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;

          try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 8000);
            const response = await fetch(rssUrl, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LensaBot/1.0)' } });
            clearTimeout(timeout);
            const xml = await response.text();

            const items: any[] = [];
            const itemRegex = /<item>([\s\S]*?)<\/item>/g;
            let match;
            while ((match = itemRegex.exec(xml)) !== null && items.length < 5) {
              const block = match[1];
              const getTag = (tag: string) => { const m = block.match(new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?(.*?)(?:\\]\\]>)?\\s*</${tag}>`, 's')); return m ? m[1].trim() : ''; };
              let title = getTag('title');
              const sep = title.lastIndexOf(' - ');
              const source = sep > 0 ? title.slice(sep + 3) : '';
              if (sep > 0) title = title.slice(0, sep);
              const link = getTag('link');
              const pubDate = getTag('pubDate');
              const description = getTag('description').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/<[^>]+>/g,'').trim();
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
                  console.warn(`[Scrape Dev] Failed to resolve Google News URL for ${item.link}:`, err.message);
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
                // Keep empty values if scraping fails
              }
            }));

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ category, items }));
          } catch (err: any) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ category, items: [], error: err.message }));
          }
          return;
        }

        // POST /api/backup/trigger — trigger robust database backup dump (pg_dump)
        if (req.method === 'POST' && reqUrl.startsWith('/api/backup/trigger')) {
          const fs = await import('fs');
          const path = await import('path');
          const { spawn } = await import('child_process');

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

          console.log(`[Backup Dev System] Manual backup triggered via web panel. Saving to ${backupFilename}...`);

          // Check if docker container is active
          const check = spawn('docker', ['ps', '-q', '-f', 'name=supabase_db_lin']);
          let checkOutput = '';
          check.stdout.on('data', (data) => { checkOutput += data.toString(); });

          check.on('close', (checkCode) => {
            if (checkCode !== 0 || !checkOutput.trim()) {
              console.error(`[Backup Dev System] Manual backup failed: Docker container 'supabase_db_lin' is not running.`);
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: "Docker container 'supabase_db_lin' is not running." }));
              return;
            }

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
                console.error(`[Backup Dev System] Manual backup failed with exit code ${code}. Stderr: ${stderr.trim()}`);
                if (fs.existsSync(backupFile)) {
                  fs.unlinkSync(backupFile);
                }
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: `pg_dump failed with exit code ${code}`, stderr }));
                return;
              }

              try {
                if (fs.existsSync(backupFile)) {
                  const stats = fs.statSync(backupFile);
                  if (stats.size > 0) {
                    console.log(`[Backup Dev System] Manual backup completed successfully: ${backupFilename} (${stats.size} bytes)`);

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
                      console.log(`[Backup Dev System] Found ${files.length} backups. Cleaning up older ones...`);
                      for (let i = 30; i < files.length; i++) {
                        fs.unlinkSync(files[i].path);
                        console.log(`[Backup Dev System] Deleted old backup file: ${files[i].name}`);
                      }
                    }

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true, filename: backupFilename, size: stats.size }));
                  } else {
                    console.error(`[Backup Dev System] Backup file was created but is empty (0 bytes).`);
                    fs.unlinkSync(backupFile);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Backup file was created but is empty.' }));
                  }
                } else {
                  console.error(`[Backup Dev System] Backup file was not created.`);
                  res.writeHead(500, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ error: 'Backup file was not created.' }));
                }
              } catch (err: any) {
                console.error(`[Backup Dev System] Error checking backup file: ${err.message}`);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
              }
            });
          });
          return;
        }

        // GET /api/backup/list — list all database backups
        if (req.method === 'GET' && reqUrl.startsWith('/api/backup/list')) {
          const fs = await import('fs');
          const path = await import('path');
          const BACKUP_DIR = path.join(__dirname, 'backups');
          
          try {
            if (!fs.existsSync(BACKUP_DIR)) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ backups: [] }));
              return;
            }

            const files = fs.readdirSync(BACKUP_DIR)
              .filter(f => f.startsWith('backup-') && f.endsWith('.sql'))
              .map(f => {
                const filePath = path.join(BACKUP_DIR, f);
                const stats = fs.statSync(filePath);
                return {
                  name: f,
                  size: stats.size,
                  createdAt: stats.mtime.toISOString()
                };
              })
              .sort((a, b) => b.name.localeCompare(a.name));

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ backups: files }));
          } catch (err: any) {
            console.error('[Backup Dev System] Failed to list backups:', err.message);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }

        // GET /api/backup/download/:filename — download backup file
        if (req.method === 'GET' && reqUrl.startsWith('/api/backup/download/')) {
          const fs = await import('fs');
          const path = await import('path');
          const filename = reqUrl.substring('/api/backup/download/'.length).split('?')[0];
          const filePath = path.join(__dirname, 'backups', filename);

          try {
            if (!fs.existsSync(filePath)) {
              res.writeHead(404, { 'Content-Type': 'text/plain' });
              res.end('File not found');
              return;
            }

            const stats = fs.statSync(filePath);
            res.writeHead(200, {
              'Content-Type': 'application/octet-stream',
              'Content-Disposition': `attachment; filename="${filename}"`,
              'Content-Length': stats.size.toString()
            });

            const readStream = fs.createReadStream(filePath);
            readStream.pipe(res);
          } catch (err: any) {
            console.error('[Backup Dev System] Download failed:', err.message);
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end('Download failed');
          }
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), devApiPlugin(env), ssrBridgePlugin()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Allow Cloudflare Tunnel hostname so the app works through lensainsignia.com
      allowedHosts: ['lensainsignia.com'],
      // Proxy Supabase API calls to the local Supabase instance.
      // The Supabase client uses window.location.origin as the base URL so that
      // requests flow through the Express proxy in SSR/production mode. In plain
      // Vite dev mode (npm run dev) there is no Express proxy, so Vite itself
      // must forward these paths to the local Supabase instance.
      proxy: {
        '/rest/v1':      { target: env.VITE_SUPABASE_URL, changeOrigin: true },
        '/auth/v1':      { target: env.VITE_SUPABASE_URL, changeOrigin: true },
        '/storage/v1':   { target: env.VITE_SUPABASE_URL, changeOrigin: true },
        '/functions/v1': { target: env.VITE_SUPABASE_URL, changeOrigin: true },
        '/realtime/v1':  { target: env.VITE_SUPABASE_URL, changeOrigin: true, ws: true },
      },
    },
    // SSR build configuration
    ssr: {
      // Keep react-helmet-async bundled (it has ESM issues when externalised)
      noExternal: ['react-helmet-async'],
    },
  };
});
