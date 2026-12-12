// src/components/SocialPostGenerator.tsx
import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { Search, Download, RefreshCw, Palette, Layers, Check, Sparkles, AlertCircle } from 'lucide-react';

// --- Types ---
type AspectRatio = '1:1' | '4:5' | '9:16';
type TemplateStyle = 'full-cover' | 'editorial-split';

interface Article {
  id: string;
  title: string;
  subtitle: string;
  excerpt: string;
  author: string;
  category: string;
  imageUrl: string;
  contentStr: string;
  contentArr: string[];
  createdAt: string;
}

// --- Gradient Color Presets ---
const GRADIENT_PRESETS = [
  { name: 'Editorial Crimson', hex: '#b91c1c' },
  { name: 'Deep Ruby', hex: '#9f1239' },
  { name: 'Vibrant Scarlet', hex: '#dc2626' },
  { name: 'Maroon Noir', hex: '#450a0a' },
  { name: 'Sunset Terracotta', hex: '#c2410c' },
];

export default function SocialPostGenerator() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);

  // Card customization states
  const [template, setTemplate] = useState<TemplateStyle>('full-cover');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('4:5');
  const [title, setTitle] = useState('');
  const [paragraph, setParagraph] = useState('');
  const [logoText, setLogoText] = useState('Lensa Insignia');
  const [socialHandle, setSocialHandle] = useState('@insighnia_creative');
  const [gradientColor, setGradientColor] = useState('#b91c1c');
  const [customColor, setCustomColor] = useState('#b91c1c');

  // Visibility toggles
  const [showGradient, setShowGradient] = useState(true);
  const [showDescription, setShowDescription] = useState(true);

  // Export states
  const [exporting, setExporting] = useState(false);
  const [imageError, setImageError] = useState(false);

  const previewContainerRef = useRef<HTMLDivElement>(null);

  // Fetch articles on mount
  useEffect(() => {
    fetchArticles();
  }, []);

  const fetchArticles = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('articles')
        .select('*')
        .order('createdAt', { ascending: false });

      if (error) throw error;
      
      const mapped: Article[] = (data || []).map((art: any) => ({
        id: art.id,
        title: art.title,
        subtitle: art.subtitle || '',
        excerpt: art.excerpt || '',
        author: art.author || '',
        category: art.category || '',
        imageUrl: art.imageUrl || '',
        contentStr: art.contentStr || '',
        contentArr: art.contentArr || [],
        createdAt: art.createdAt,
      }));

      setArticles(mapped);
      if (mapped.length > 0) {
        handleSelectArticle(mapped[0]);
      }
    } catch (err) {
      console.error('Error fetching articles for post maker:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectArticle = (art: Article) => {
    setSelectedArticle(art);
    setTitle(art.title);
    
    // Extract first paragraph
    const contentText = art.contentStr || (art.contentArr ? art.contentArr.join('\n\n') : '');
    const paragraphs = contentText 
      ? contentText.split(/\n{2,}/).filter((p: string) => p.trim() !== '') 
      : art.contentArr || [];
    
    // Clean markdown syntax from first paragraph
    const rawPara = paragraphs[0] || '';
    const cleanPara = rawPara
      .replace(/[#*`_~]/g, '') // Remove simple markdown symbols
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // [text](url) -> text
      .trim();

    setParagraph(cleanPara);
    setImageError(false);
  };

  // Helper to convert hex to RGBA
  const hexToRgba = (hex: string, alpha: number): string => {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  // Clean list of articles based on search
  const filteredArticles = articles.filter(art => 
    art.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    art.category.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // High-resolution export using canvas
  const handleDownload = async () => {
    if (!selectedArticle) return;
    setExporting(true);

    try {
      // Determine size
      let width = 1080;
      let height = 1350; // default 4:5

      if (aspectRatio === '1:1') {
        height = 1080;
      } else if (aspectRatio === '9:16') {
        height = 1920;
      }

      // Create canvas
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not get canvas context');

      // 1. Draw Background / Cover Image
      let bgLoaded = false;
      if (selectedArticle.imageUrl) {
        try {
          const loadImg = (src: string): Promise<HTMLImageElement | null> => {
            return new Promise((resolve) => {
              const imgObj = new Image();
              imgObj.crossOrigin = 'anonymous';
              imgObj.onload = () => resolve(imgObj);
              imgObj.onerror = () => resolve(null);
              imgObj.src = src;
            });
          };

          // Try direct first
          let img = await loadImg(selectedArticle.imageUrl);
          
          // If direct CORS fails and it's an external URL, try via image proxy
          if (!img && (selectedArticle.imageUrl.startsWith('http://') || selectedArticle.imageUrl.startsWith('https://'))) {
            const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(selectedArticle.imageUrl)}`;
            img = await loadImg(proxyUrl);
          }

          if (img) {
            // Draw image covering the targeted area
            let drawY = 0;
            let drawH = height;

            if (template === 'editorial-split') {
              // Editorial split: top section is white, image is in bottom part
              const splitHeight = aspectRatio === '9:16' ? 600 : aspectRatio === '4:5' ? 450 : 350;
              drawY = splitHeight;
              drawH = height - splitHeight;
            }

            // Cover math (maintain aspect ratio of image inside destination rect)
            const imgRatio = img.naturalWidth / img.naturalHeight;
            const destRatio = width / drawH;
            let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;

            if (imgRatio > destRatio) {
              // Image is wider than destination
              sw = img.naturalHeight * destRatio;
              sx = (img.naturalWidth - sw) / 2;
            } else {
              // Image is taller than destination
              sh = img.naturalWidth / destRatio;
              sy = (img.naturalHeight - sh) / 2;
            }

            ctx.drawImage(img, sx, sy, sw, sh, 0, drawY, width, drawH);
            bgLoaded = true;
          }
        } catch (e) {
          console.warn('Could not load cover image for canvas. Falling back to background.', e);
        }
      }

      // Fallback solid background if image failed or doesn't exist
      if (!bgLoaded) {
        let drawY = 0;
        let drawH = height;

        if (template === 'editorial-split') {
          const splitHeight = aspectRatio === '9:16' ? 600 : aspectRatio === '4:5' ? 450 : 350;
          drawY = splitHeight;
          drawH = height - splitHeight;
        }

        // Draw solid dark grey background
        ctx.fillStyle = '#22252a';
        ctx.fillRect(0, drawY, width, drawH);
      }

      // 2. Draw Red Gradient overlay (only if toggled on)
      if (showGradient) {
        let gradStartY = 0;
        let gradEndY = height;

        if (template === 'editorial-split') {
          const splitHeight = aspectRatio === '9:16' ? 600 : aspectRatio === '4:5' ? 450 : 350;
          gradStartY = splitHeight;
        } else {
          // Full cover gradient starts higher up to preserve overlay text readability
          gradStartY = aspectRatio === '9:16' ? 500 : aspectRatio === '4:5' ? 300 : 200;
        }

        const grad = ctx.createLinearGradient(0, gradStartY, 0, gradEndY);
        grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        grad.addColorStop(0.4, hexToRgba(gradientColor, 0.45));
        grad.addColorStop(0.8, hexToRgba(gradientColor, 0.95));
        grad.addColorStop(1, hexToRgba(gradientColor, 1.0));

        ctx.fillStyle = grad;
        if (template === 'editorial-split') {
          const splitHeight = aspectRatio === '9:16' ? 600 : aspectRatio === '4:5' ? 450 : 350;
          ctx.fillRect(0, splitHeight, width, height - splitHeight);
        } else {
          ctx.fillRect(0, 0, width, height);
        }
      }

      // Helper to draw rounded translucent box
      const drawRoundedRect = (
        c: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        h: number,
        r: number,
        fill: string
      ) => {
        c.beginPath();
        c.moveTo(x + r, y);
        c.lineTo(x + w - r, y);
        c.quadraticCurveTo(x + w, y, x + w, y + r);
        c.lineTo(x + w, y + h - r);
        c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        c.lineTo(x + r, y + h);
        c.quadraticCurveTo(x, y + h, x, y + h - r);
        c.lineTo(x, y + r);
        c.quadraticCurveTo(x, y, x + r, y);
        c.closePath();
        c.fillStyle = fill;
        c.fill();
      };

      // Helper for wrapping text
      const drawWrappedText = (
        c: CanvasRenderingContext2D,
        textStr: string,
        x: number,
        y: number,
        maxWidth: number,
        lineHeight: number,
        align: 'center' | 'left' = 'left'
      ): number => {
        c.textAlign = align;
        const paragraphs = textStr.split('\n');
        let currentY = y;

        for (const para of paragraphs) {
          if (!para.trim()) {
            currentY += lineHeight * 0.5;
            continue;
          }
          const words = para.split(' ');
          let line = '';

          for (let n = 0; n < words.length; n++) {
            const testLine = line + words[n] + ' ';
            const metrics = c.measureText(testLine);
            const testWidth = metrics.width;
            if (testWidth > maxWidth && n > 0) {
              c.fillText(line, x, currentY);
              line = words[n] + ' ';
              currentY += lineHeight;
            } else {
              line = testLine;
            }
          }
          c.fillText(line, x, currentY);
          currentY += lineHeight;
        }
        return currentY;
      };

      // 3. Draw layout text & UI elements based on template style
      if (template === 'editorial-split') {
        const splitHeight = aspectRatio === '9:16' ? 600 : aspectRatio === '4:5' ? 450 : 350;

        // Top White Section
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, splitHeight);

        // Logo text (serif)
        ctx.fillStyle = '#111111';
        ctx.textAlign = 'center';
        ctx.font = `600 ${aspectRatio === '9:16' ? 44 : 38}px "Playfair Display", Georgia, serif`;
        const logoY = aspectRatio === '9:16' ? 140 : aspectRatio === '4:5' ? 110 : 90;
        ctx.fillText(logoText, width / 2, logoY);

        // Title (serif bold)
        ctx.fillStyle = '#111111';
        ctx.font = `bold ${aspectRatio === '9:16' ? 44 : 38}px "Playfair Display", Georgia, serif`;
        const titleY = logoY + (aspectRatio === '9:16' ? 80 : 70);
        const titleMaxW = 880;
        const titleLineH = aspectRatio === '9:16' ? 58 : 50;

        // Draw title (and get bottom coordinate)
        drawWrappedText(ctx, title, width / 2, titleY, titleMaxW, titleLineH, 'center');

        // Draw Box + Paragraph in Red Gradient Section (only if toggled on)
        if (showDescription) {
          const boxW = 880;
          const boxH = aspectRatio === '9:16' ? 460 : aspectRatio === '4:5' ? 360 : 300;
          const boxX = 100;
          const boxY = aspectRatio === '9:16' ? 1080 : aspectRatio === '4:5' ? 780 : 620;
          const boxRadius = aspectRatio === '9:16' ? 40 : 30;

          // Curved dark translucent box (translucent black)
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, boxRadius, 'rgba(0, 0, 0, 0.55)');

          // Paragraph text inside box
          ctx.fillStyle = '#ffffff';
          ctx.font = `300 ${aspectRatio === '9:16' ? 30 : 26}px "Inter", sans-serif`;
          const marginX = 50;
          const marginY = aspectRatio === '9:16' ? 70 : 50;
          const textMaxW = boxW - marginX * 2;
          const textLineH = aspectRatio === '9:16' ? 46 : 38;

          drawWrappedText(
            ctx,
            paragraph,
            boxX + boxW / 2,
            boxY + marginY + (aspectRatio === '9:16' ? 10 : 5),
            textMaxW,
            textLineH,
            'center'
          );
        }

        // Social Handle
        ctx.fillStyle = '#ffffff';
        ctx.font = `500 ${aspectRatio === '9:16' ? 28 : 24}px "Inter", sans-serif`;
        ctx.textAlign = 'center';
        const socialY = height - (aspectRatio === '9:16' ? 100 : 80);
        ctx.fillText(socialHandle, width / 2, socialY);

      } else {
        // --- Template: Full Cover (Screenshot Style) ---
        // Logo Text at top
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = `600 ${aspectRatio === '9:16' ? 44 : 38}px "Playfair Display", Georgia, serif`;
        const logoY = aspectRatio === '9:16' ? 150 : aspectRatio === '4:5' ? 110 : 90;
        ctx.fillText(logoText, width / 2, logoY);

        // Title text in the center/middle (uppercase, white)
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${aspectRatio === '9:16' ? 48 : 42}px "Playfair Display", Georgia, serif`;
        const titleY = aspectRatio === '9:16' ? 740 : aspectRatio === '4:5' ? 520 : 420;
        const titleMaxW = 880;
        const titleLineH = aspectRatio === '9:16' ? 62 : 54;
        
        const finalTitleY = drawWrappedText(ctx, title.toUpperCase(), width / 2, titleY, titleMaxW, titleLineH, 'center');

        // Divider Line (white) below the title
        const lineY = finalTitleY + (aspectRatio === '9:16' ? 10 : 5);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(width / 2 - 300, lineY);
        ctx.lineTo(width / 2 + 300, lineY);
        ctx.stroke();

        // Rounded translucent box for paragraph (only if toggled on)
        if (showDescription) {
          const boxW = 880;
          const boxH = aspectRatio === '9:16' ? 460 : aspectRatio === '4:5' ? 360 : 300;
          const boxX = 100;
          const boxY = lineY + (aspectRatio === '9:16' ? 70 : 50);
          const boxRadius = aspectRatio === '9:16' ? 40 : 30;

          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, boxRadius, 'rgba(0, 0, 0, 0.55)');

          // Paragraph text inside box
          ctx.fillStyle = '#ffffff';
          ctx.font = `300 ${aspectRatio === '9:16' ? 30 : 26}px "Inter", sans-serif`;
          const marginX = 50;
          const marginY = aspectRatio === '9:16' ? 70 : 50;
          const textMaxW = boxW - marginX * 2;
          const textLineH = aspectRatio === '9:16' ? 46 : 38;

          drawWrappedText(
            ctx,
            paragraph,
            boxX + boxW / 2,
            boxY + marginY + (aspectRatio === '9:16' ? 10 : 5),
            textMaxW,
            textLineH,
            'center'
          );
        }

        // Social Handle
        ctx.fillStyle = '#ffffff';
        ctx.font = `500 ${aspectRatio === '9:16' ? 28 : 24}px "Inter", sans-serif`;
        ctx.textAlign = 'center';
        const socialY = height - (aspectRatio === '9:16' ? 100 : 80);
        ctx.fillText(socialHandle, width / 2, socialY);
      }

      // Trigger Download via Blob
      const filename = `share_${(selectedArticle.title || 'post').slice(0, 30).replace(/[^a-zA-Z0-9]/g, '_')}_${aspectRatio.replace(':', 'x')}.png`;

      await new Promise<void>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (!blob) {
            try {
              const dataUrl = canvas.toDataURL('image/png');
              const link = document.createElement('a');
              link.download = filename;
              link.href = dataUrl;
              link.click();
              resolve();
            } catch (e) {
              reject(e);
            }
            return;
          }

          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.download = filename;
          link.href = blobUrl;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
          resolve();
        }, 'image/png');
      });

    } catch (err) {
      console.error('Failed to generate sharing image:', err);
      alert('Terdapat kesalahan saat membuat gambar. Silakan coba kembali.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row gap-8 min-h-[600px]">
      {/* LEFT COLUMN: Controls Side */}
      <div className="w-full lg:w-5/12 bg-gray-50 p-6 rounded-2xl border border-gray-200 flex flex-col gap-6">
        
        {/* Article selection */}
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
            1. Pilih Artikel
          </label>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Cari artikel berdasarkan judul..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>

          <div className="max-h-48 overflow-y-auto border border-gray-150 rounded-xl bg-white text-sm divide-y divide-gray-100">
            {loading ? (
              <div className="p-4 text-center text-gray-500">Memuat artikel...</div>
            ) : filteredArticles.length === 0 ? (
              <div className="p-4 text-center text-gray-500">Tidak ada artikel ditemukan</div>
            ) : (
              filteredArticles.map(art => (
                <button
                  key={art.id}
                  onClick={() => handleSelectArticle(art)}
                  className={`w-full text-left p-3 hover:bg-gray-50 flex items-start gap-3 transition-colors ${selectedArticle?.id === art.id ? 'bg-red-50/50 hover:bg-red-50' : ''}`}
                >
                  {art.imageUrl && (
                    <img 
                      src={art.imageUrl} 
                      alt="" 
                      className="w-12 h-9 rounded object-cover flex-shrink-0 border border-gray-100"
                      onError={() => setImageError(true)}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-gray-800 truncate">{art.title}</div>
                    <div className="text-[10px] text-gray-400 font-medium">{art.category} • {new Date(art.createdAt).toLocaleDateString()}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Template Style */}
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
            2. Gaya Template
          </label>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setTemplate('full-cover')}
              className={`py-3 px-4 rounded-xl border text-sm font-semibold flex flex-col items-center justify-center gap-1 transition-all ${template === 'full-cover' ? 'border-red-600 bg-red-50/30 text-red-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              <span className="font-bold">Cover Penuh</span>
              <span className="text-[10px] opacity-75 font-normal">Sesuai screenshot ref</span>
            </button>
            <button
              onClick={() => setTemplate('editorial-split')}
              className={`py-3 px-4 rounded-xl border text-sm font-semibold flex flex-col items-center justify-center gap-1 transition-all ${template === 'editorial-split' ? 'border-red-600 bg-red-50/30 text-red-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              <span className="font-bold">Split Editorial</span>
              <span className="text-[10px] opacity-75 font-normal">Header logo & judul putih</span>
            </button>
          </div>
        </div>

        {/* Aspect Ratio */}
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
            3. Ukuran / Rasio Aspek
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(['1:1', '4:5', '9:16'] as AspectRatio[]).map((ratio) => (
              <button
                key={ratio}
                onClick={() => setAspectRatio(ratio)}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${aspectRatio === ratio ? 'border-red-600 bg-red-50/30 text-red-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                {ratio === '1:1' ? 'Square (1:1)' : ratio === '4:5' ? 'Portrait (4:5)' : 'Story (9:16)'}
              </button>
            ))}
          </div>
        </div>

        {/* Gradient Presets */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              4. Warna Gradasi Merah
            </label>
            <span className="text-[10px] font-bold text-gray-400">Pilih Preset / Custom</span>
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {GRADIENT_PRESETS.map((preset) => (
              <button
                key={preset.name}
                onClick={() => {
                  setGradientColor(preset.hex);
                  setCustomColor(preset.hex);
                }}
                className={`w-7 h-7 rounded-full relative transition-all border border-black/15 shadow-sm`}
                style={{ backgroundColor: preset.hex }}
                title={preset.name}
              >
                {gradientColor === preset.hex && (
                  <Check className="absolute inset-0 m-auto text-white" size={14} strokeWidth={3} />
                )}
              </button>
            ))}
            {/* Custom Picker */}
            <div className="flex items-center gap-1.5 ml-2 border-l pl-3 border-gray-200">
              <input
                type="color"
                value={customColor}
                onChange={(e) => {
                  setCustomColor(e.target.value);
                  setGradientColor(e.target.value);
                }}
                className="w-7 h-7 rounded-lg border-0 cursor-pointer p-0 bg-transparent"
              />
              <span className="text-xs font-mono text-gray-500 uppercase">{gradientColor}</span>
            </div>
          </div>
        </div>

        {/* Visibility Toggles */}
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
            5. Tampilan Elemen
          </label>
          <div className="flex flex-col gap-2">
            {/* Toggle: Gradient */}
            <button
              onClick={() => setShowGradient(v => !v)}
              className={`flex items-center justify-between w-full px-3 py-2 rounded-xl border text-xs font-semibold transition-all ${
                showGradient
                  ? 'border-red-400 bg-red-50/40 text-red-700'
                  : 'border-gray-200 bg-white text-gray-400'
              }`}
            >
              <span className="flex items-center gap-2">
                <Layers size={13} />
                Overlay Gradasi
              </span>
              <span
                className={`w-8 h-4 rounded-full flex items-center transition-colors ${
                  showGradient ? 'bg-red-500 justify-end' : 'bg-gray-300 justify-start'
                }`}
              >
                <span className="w-3 h-3 bg-white rounded-full mx-0.5 shadow-sm" />
              </span>
            </button>

            {/* Toggle: Description */}
            <button
              onClick={() => setShowDescription(v => !v)}
              className={`flex items-center justify-between w-full px-3 py-2 rounded-xl border text-xs font-semibold transition-all ${
                showDescription
                  ? 'border-red-400 bg-red-50/40 text-red-700'
                  : 'border-gray-200 bg-white text-gray-400'
              }`}
            >
              <span className="flex items-center gap-2">
                <Palette size={13} />
                Kotak Deskripsi Singkat
              </span>
              <span
                className={`w-8 h-4 rounded-full flex items-center transition-colors ${
                  showDescription ? 'bg-red-500 justify-end' : 'bg-gray-300 justify-start'
                }`}
              >
                <span className="w-3 h-3 bg-white rounded-full mx-0.5 shadow-sm" />
              </span>
            </button>
          </div>
        </div>

        {/* Customize Text Fields */}
        <div className="space-y-4">
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider border-b pb-1">
            6. Sesuaikan Teks
          </label>

          <div>
            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
              Logo Branding
            </label>
            <input
              type="text"
              value={logoText}
              onChange={(e) => setLogoText(e.target.value)}
              className="w-full text-xs p-2 bg-white border border-gray-200 rounded-lg focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
              Judul Post (Akan di-UPPERCASE otomatis pada Template 1)
            </label>
            <textarea
              rows={2}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-xs p-2 bg-white border border-gray-200 rounded-lg focus:outline-none resize-y"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
              Paragraf Pertama (Usahakan singkat agar pas di box)
            </label>
            <textarea
              rows={4}
              value={paragraph}
              onChange={(e) => setParagraph(e.target.value)}
              className="w-full text-xs p-2 bg-white border border-gray-200 rounded-lg focus:outline-none resize-y"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
              Watermark / Username
            </label>
            <input
              type="text"
              value={socialHandle}
              onChange={(e) => setSocialHandle(e.target.value)}
              className="w-full text-xs p-2 bg-white border border-gray-200 rounded-lg focus:outline-none"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <button
          onClick={handleDownload}
          disabled={!selectedArticle || exporting}
          className="w-full py-3.5 bg-red-650 hover:bg-red-750 text-white rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-red-600/15 disabled:opacity-50 disabled:cursor-not-allowed transition-all mt-2"
        >
          {exporting ? (
            <>
              <RefreshCw className="animate-spin" size={18} />
              <span>Membuat Gambar...</span>
            </>
          ) : (
            <>
              <Download size={18} />
              <span>Download PNG</span>
            </>
          )}
        </button>

      </div>

      {/* RIGHT COLUMN: Live WYSIWYG Preview */}
      <div className="flex-1 flex flex-col items-center justify-start bg-gray-50 p-6 rounded-2xl border border-gray-200">
        <div className="w-full flex justify-between items-center mb-4 pb-2 border-b">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-red-600" />
            <h3 className="text-sm font-bold text-gray-800">Live Post Preview</h3>
          </div>
          <span className="text-xs bg-gray-200 px-2 py-0.5 rounded-full font-bold text-gray-500 uppercase">
            {aspectRatio === '1:1' ? '1080 x 1080 px' : aspectRatio === '4:5' ? '1080 x 1350 px' : '1080 x 1920 px'}
          </span>
        </div>

        {selectedArticle ? (
          <div className="w-full flex justify-center items-center py-4 bg-gray-100/50 rounded-xl overflow-hidden">
            {/* The wrapper that scales based on aspect ratio */}
            <div 
              ref={previewContainerRef}
              className="shadow-2xl relative overflow-hidden transition-all bg-white"
              style={{
                width: '320px',
                height: aspectRatio === '1:1' ? '320px' : aspectRatio === '4:5' ? '400px' : '568px',
                fontFamily: '"Inter", sans-serif'
              }}
            >
              {/* Cover Image Background (for bottom or full) */}
              {selectedArticle.imageUrl ? (
                <div 
                  className="absolute inset-0 bg-cover bg-center transition-all"
                  style={{ 
                    backgroundImage: `url(${selectedArticle.imageUrl})`,
                    top: template === 'editorial-split' 
                      ? (aspectRatio === '9:16' ? '31.25%' : aspectRatio === '4:5' ? '33.33%' : '32.4%') 
                      : '0%'
                  }}
                />
              ) : (
                <div 
                  className="absolute inset-0 bg-slate-800 flex items-center justify-center text-white text-xs opacity-50"
                  style={{ 
                    top: template === 'editorial-split' 
                      ? (aspectRatio === '9:16' ? '31.25%' : aspectRatio === '4:5' ? '33.33%' : '32.4%') 
                      : '0%'
                  }}
                >
                  Tidak ada gambar cover
                </div>
              )}

              {/* Red Gradient overlay */}
              {showGradient && (
                <div 
                  className="absolute inset-0 pointer-events-none transition-all"
                  style={{
                    top: template === 'editorial-split' 
                      ? (aspectRatio === '9:16' ? '31.25%' : aspectRatio === '4:5' ? '33.33%' : '32.4%') 
                      : '0%',
                    background: `linear-gradient(to bottom, rgba(0,0,0,0) 0%, ${hexToRgba(gradientColor, 0.45)} 40%, ${hexToRgba(gradientColor, 0.95)} 80%, ${gradientColor} 100%)`
                  }}
                />
              )}

              {/* Style 1: Full Cover */}
              {template === 'full-cover' && (
                <div className="absolute inset-0 flex flex-col justify-between p-5 text-white z-10">
                  {/* Top Brand Logo */}
                  <div 
                    className="text-center font-bold text-[13px] tracking-wider" 
                    style={{ fontFamily: '"Playfair Display", Georgia, serif' }}
                  >
                    {logoText}
                  </div>

                  {/* Content Container (pushes handle to bottom) */}
                  <div className="flex-1 flex flex-col justify-end mb-2">
                    {/* Title */}
                    <h4 
                      className="text-center font-bold leading-tight mb-2 uppercase text-[12px] tracking-wide"
                      style={{ fontFamily: '"Playfair Display", Georgia, serif' }}
                    >
                      {title}
                    </h4>

                    {/* Divider Line */}
                    <div className="w-40 h-[1.5px] bg-white/70 mx-auto mb-3" />

                    {/* Translucent Rounded Paragraph Box */}
                    {showDescription && (
                      <div 
                        className="bg-black/55 backdrop-blur-[3px] rounded-xl p-3 flex items-center justify-center text-center overflow-hidden border border-white/5"
                        style={{ 
                          height: aspectRatio === '9:16' ? '120px' : aspectRatio === '4:5' ? '95px' : '85px'
                        }}
                      >
                        <p className="text-[7.5px] leading-relaxed line-clamp-5 text-white/90 font-light">
                          {paragraph}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Watermark Handle */}
                  <div className="text-center text-[7.5px] font-medium tracking-wide text-white/90">
                    {socialHandle}
                  </div>
                </div>
              )}

              {/* Style 2: Editorial Split */}
              {template === 'editorial-split' && (
                <div className="absolute inset-0 flex flex-col justify-between text-white z-10">
                  {/* White Top Header */}
                  <div 
                    className="bg-white text-ink p-4 flex flex-col justify-center items-center text-center border-b border-gray-100"
                    style={{
                      height: aspectRatio === '9:16' ? '31.25%' : aspectRatio === '4:5' ? '33.33%' : '32.4%'
                    }}
                  >
                    <div 
                      className="font-bold text-[12px] text-gray-900 mb-1" 
                      style={{ fontFamily: '"Playfair Display", Georgia, serif' }}
                    >
                      {logoText}
                    </div>
                    <h4 
                      className="font-extrabold text-[11px] leading-tight text-gray-800 line-clamp-3"
                      style={{ fontFamily: '"Playfair Display", Georgia, serif' }}
                    >
                      {title}
                    </h4>
                  </div>

                  {/* Bottom section overlay and box */}
                  <div className="flex-1 flex flex-col justify-end p-5">
                    {/* Translucent Paragraph Box */}
                    {showDescription && (
                      <div 
                        className="bg-black/55 backdrop-blur-[3px] rounded-xl p-3 flex items-center justify-center text-center overflow-hidden mb-3 border border-white/5"
                        style={{ 
                          height: aspectRatio === '9:16' ? '120px' : aspectRatio === '4:5' ? '95px' : '85px'
                        }}
                      >
                        <p className="text-[7.5px] leading-relaxed line-clamp-5 text-white/90 font-light">
                          {paragraph}
                        </p>
                      </div>
                    )}

                    {/* Watermark Handle */}
                    <div className="text-center text-[7.5px] font-medium tracking-wide text-white/90">
                      {socialHandle}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400 gap-2">
            <AlertCircle size={32} className="opacity-50" />
            <p className="text-sm font-semibold">Pilih artikel terlebih dahulu</p>
          </div>
        )}

        <div className="mt-4 p-4 bg-yellow-50/50 border border-yellow-200 rounded-xl text-[11px] text-yellow-800 leading-relaxed max-w-md">
          <strong>Tips:</strong> Untuk hasil gambar terbaik, pastikan artikel memiliki gambar cover yang berkualitas. Jika gambar cover memiliki masalah perizinan (CORS), generator akan mendownload dengan gradasi warna solid merah yang tetap terlihat profesional.
        </div>
      </div>
    </div>
  );
}
