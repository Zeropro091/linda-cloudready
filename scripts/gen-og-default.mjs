import sharp from 'sharp';
import { writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#0f0f0f"/>
  <rect x="0" y="0" width="1200" height="6" fill="#b91c1c"/>
  <rect x="0" y="624" width="1200" height="6" fill="#b91c1c"/>
  <rect x="80" y="260" width="1040" height="2" fill="#222"/>
  <text x="80" y="200" font-family="Georgia, serif" font-size="72" font-weight="bold" fill="white">Lensa Insignia</text>
  <text x="80" y="310" font-family="Arial, sans-serif" font-size="28" fill="#888">Independent News &amp; Analysis</text>
  <rect x="80" y="360" width="80" height="4" fill="#b91c1c"/>
  <text x="80" y="420" font-family="Arial, sans-serif" font-size="22" fill="#555">lensainsignia.com</text>
</svg>`;

const outPath = path.resolve(__dirname, '../public/og-default.png');

sharp(Buffer.from(svg))
  .png({ quality: 90 })
  .toBuffer()
  .then(buf => {
    writeFileSync(outPath, buf);
    console.log('✅ og-default.png generated:', outPath, `(${(buf.length / 1024).toFixed(1)} KB)`);
  })
  .catch(err => {
    console.error('❌ Failed:', err.message);
    process.exit(1);
  });
