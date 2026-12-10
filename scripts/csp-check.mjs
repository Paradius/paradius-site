// Serves dist/ with the Content-Security-Policy from vercel.json and opens every page
// in headless Chromium, reporting CSP violations and failed requests.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const PORT = 4399;
const DIST = 'dist';
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const csp = process.env.CSP ?? vercel.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.xml': 'application/xml', '.txt': 'text/plain' };

const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  let file = join(DIST, p);
  try { if (statSync(file).isDirectory()) file = join(file, 'index.html'); } catch { file = file + '.html'; }
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(PORT, r));

const pages = [];
(function walk(d) { for (const e of readdirSync(d)) { const f = join(d, e); if (statSync(f).isDirectory()) walk(f); else if (e.endsWith('.html')) pages.push('/' + f.slice(DIST.length + 1).replace(/index\.html$/, '')); } })(DIST);

const browser = await chromium.launch();
const ctx = await browser.newContext();
let violations = 0;
for (const path of pages) {
  const page = await ctx.newPage();
  const found = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/.test(m.text())) found.push(m.text()); });
  page.on('requestfailed', (r) => found.push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  await page.goto(`http://localhost:${PORT}${path}`, { waitUntil: 'networkidle' });
  await page.mouse.wheel(0, 4000); await page.waitForTimeout(500);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
  console.log(`${found.length ? 'FAIL' : 'ok  '} ${path}  fonts=${[...new Set(fonts)].join(',') || 'none'}`);
  for (const f of found) { violations++; console.log('    ' + f.slice(0, 220)); }
  await page.close();
}
await browser.close(); server.close();
console.log(`\n${pages.length} pages, ${violations} violations`);
process.exit(violations ? 1 : 0);
