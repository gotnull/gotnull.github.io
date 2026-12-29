#!/usr/bin/env node
// Loads the game page in headless Chrome and fails if the game is broken.
//
//   node ghost/game_check.js [--root DIR] [--shots DIR]
//
// It does not know what the game is. The program may turn it into anything,
// so this checks what any working game page must do:
//   1. static: _data/game.json has the keys the layout renders and nothing
//      else, every external URL is https on an allowed host (script hosts
//      with a pinned version), the markup holds no tags or Liquid the layout
//      would mangle, files are within size, and no text has an em dash or
//      emoji
//   2. in Chrome, at desktop and phone sizes: the page loads with no page
//      error, console error, failed request or request to another host; the
//      game area is not blank and moves on its own; keys, mouse, touch and a
//      click on each button leave it running without errors; it keeps
//      running; it fits a phone; and window.Game.selfTest(), if the game
//      defines one, reports no failures
//
// --root is a directory laid out like the site (default: this repository).
// --shots writes a screenshot of the game area per size, so the program can
// see what it made. Exit 0 is a pass, 1 is a broken game, and 2 means the
// check could not run (no Chrome, or Chrome did not start), which says
// nothing about the game.
'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
function arg(name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}
const ROOT = path.resolve(arg('--root', REPO));
const SHOTS = arg('--shots', null);
const GAME_DIR = path.join(ROOT, 'assets/game');
const MARKUP = path.join(ROOT, '_includes/game.html');
const META = path.join(ROOT, '_data/game.json');

// Hosts the page may load from. Script hosts must pin a version in the URL.
const SCRIPT_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'esm.sh', 'ga.jspm.io'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const HOSTS = SCRIPT_HOSTS.concat(FONT_HOSTS);
const META_KEYS = ['title', 'subtitle', 'module', 'scripts', 'styles', 'importmap'];
const LIMITS = { file: 512 * 1024, total: 3 * 1024 * 1024, files: 80, markup: 48 * 1024 };
const EXTENSIONS = ['.js', '.mjs', '.css', '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg',
  '.mp3', '.ogg', '.wav', '.glsl', '.txt', '.woff2'];
const TEXT_EXT = ['.js', '.mjs', '.css', '.json', '.svg', '.glsl', '.txt'];
const BANNED_TAGS = ['script', 'link', 'iframe', 'object', 'embed', 'base', 'meta', 'html', 'head', 'body'];

// Inside Codex's sandbox Chrome cannot start, so the improver runs this
// same check outside it and points GAME_CHECK_URL at it. The answer is the
// same output and exit status as running it here.
if (process.env.GAME_CHECK_URL && !argv.includes('--describe')) {
  http.get(process.env.GAME_CHECK_URL, res => {
    let body = '';
    res.on('data', c => { body += c; });
    res.on('end', () => { process.stdout.write(body); process.exit(res.statusCode === 200 ? 0 : res.statusCode === 503 ? 2 : 1); });
  }).on('error', e => { console.error('game check: the check service did not answer: ' + e.message); process.exit(2); });
  return;
}

if (argv.includes('--describe')) {
  // The improver puts these into the prompt so the rules are stated once.
  console.log(JSON.stringify({
    hosts: HOSTS,
    limits: `${LIMITS.file / 1024} KB a file and ${LIMITS.total / 1024 / 1024} MB in all in assets/game, ` +
      `${LIMITS.files} files, ${LIMITS.markup / 1024} KB of markup`
  }));
  process.exit(0);
}

const failures = [];
function fail(message) { failures.push(message); }
function cannotRun(reason) { console.error('game check: COULD NOT RUN\n  - ' + reason); process.exit(2); }
function assert(condition, message) { if (!condition) fail(message); }
function finish() {
  if (failures.length) {
    console.error('game check: FAIL');
    for (const f of [...new Set(failures)]) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('game check: PASS');
  process.exit(0);
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out); else out.push(full);
  }
  return out;
}

function checkUrl(url, where, needsVersion) {
  let u;
  try { u = new URL(url); } catch (e) { fail(`${where}: "${url}" is not a full URL`); return; }
  if (u.protocol !== 'https:') { fail(`${where}: ${url} must use https`); return; }
  if (!HOSTS.includes(u.hostname)) { fail(`${where}: ${u.hostname} is not an allowed host (${HOSTS.join(', ')})`); return; }
  if (needsVersion && SCRIPT_HOSTS.includes(u.hostname) && !/@\d|\/v?\d+\.\d+/.test(u.pathname)) {
    fail(`${where}: ${url} does not pin a version`);
  }
}

// 1. Static checks.
let meta = {};
if (!fs.existsSync(META)) fail('_data/game.json is missing');
else {
  try { meta = JSON.parse(fs.readFileSync(META, 'utf8')); } catch (e) { fail(`_data/game.json does not parse: ${e.message}`); }
}
if (!meta || typeof meta !== 'object' || Array.isArray(meta)) { fail('_data/game.json must be an object'); meta = {}; }
for (const k of Object.keys(meta)) assert(META_KEYS.includes(k), `_data/game.json has an unknown key "${k}"; the keys are ${META_KEYS.join(', ')}`);
assert(typeof meta.title === 'string' && meta.title.trim() && meta.title.length <= 40, '_data/game.json title must be a string of 1 to 40 characters');
assert(meta.subtitle === undefined || (typeof meta.subtitle === 'string' && meta.subtitle.length <= 140), '_data/game.json subtitle must be a string of at most 140 characters');
assert(meta.module === undefined || typeof meta.module === 'boolean', '_data/game.json module must be true or false');
for (const key of ['scripts', 'styles']) {
  const list = meta[key] === undefined ? [] : meta[key];
  if (!Array.isArray(list) || !list.every(s => typeof s === 'string')) fail(`_data/game.json ${key} must be a list of URLs`);
  else list.forEach(s => checkUrl(s, `_data/game.json ${key}`, key === 'scripts'));
}
const importmap = meta.importmap === undefined ? {} : meta.importmap;
if (!importmap || typeof importmap !== 'object' || Array.isArray(importmap) || !Object.values(importmap).every(v => typeof v === 'string')) {
  fail('_data/game.json importmap must map module names to URLs');
} else {
  for (const [name, url] of Object.entries(importmap)) {
    if (url.startsWith('/assets/game/') || url.startsWith('./') || url.startsWith('../')) continue;
    checkUrl(url, `importmap "${name}"`, true);
  }
}

let markup = '';
if (!fs.existsSync(MARKUP)) fail('_includes/game.html is missing');
else markup = fs.readFileSync(MARKUP, 'utf8');
assert(Buffer.byteLength(markup) <= LIMITS.markup, `_includes/game.html is over ${LIMITS.markup / 1024} KB`);
for (const tag of BANNED_TAGS) assert(!new RegExp(`<${tag}[\\s>/]`, 'i').test(markup), `_includes/game.html must not contain a <${tag}> tag`);
assert(!/\{\{|\{%/.test(markup), '_includes/game.html must not contain {{ or {% (the site build reads them as Liquid)');
for (const m of markup.matchAll(/\ssrc\s*=\s*["']([^"']+)["']/gi)) {
  if (/^https?:/i.test(m[1])) checkUrl(m[1], '_includes/game.html src', false);
}

const files = walk(GAME_DIR);
assert(fs.existsSync(path.join(GAME_DIR, 'main.js')), 'assets/game/main.js is missing');
assert(files.length <= LIMITS.files, `assets/game has ${files.length} files; the limit is ${LIMITS.files}`);
let total = 0;
const texts = [['_includes/game.html', markup], ['_data/game.json', fs.existsSync(META) ? fs.readFileSync(META, 'utf8') : '']];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  const size = fs.statSync(file).size;
  total += size;
  assert(size <= LIMITS.file, `${rel} is over ${LIMITS.file / 1024} KB`);
  assert(EXTENSIONS.includes(path.extname(file).toLowerCase()), `${rel}: ${path.extname(file) || 'no extension'} is not an allowed file type`);
  assert(!path.relative(GAME_DIR, file).split(path.sep).some(p => p.startsWith('_') || p.startsWith('.')),
    `${rel}: names starting with _ or . are dropped by the site build`);
  if (TEXT_EXT.includes(path.extname(file).toLowerCase())) {
    const text = fs.readFileSync(file, 'utf8');
    assert(!text.startsWith('---'), `${rel} starts with ---, which the site build reads as front matter`);
    if (/\.m?js$/.test(file)) {
      assert(!/document\.write\s*\(/.test(text), `${rel} must not use document.write`);
      for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](https?:[^"']+)["']/g)) checkUrl(m[1], `${rel} import`, true);
    }
    texts.push([rel, text]);
  }
}
assert(total <= LIMITS.total, `assets/game is ${Math.round(total / 1024)} KB; the limit is ${LIMITS.total / 1024 / 1024} MB`);
for (const [name, text] of texts) {
  assert(!text.includes('—'), `${name} contains an em dash`);
  assert(!/\p{Extended_Pictographic}/u.test(text), `${name} contains an emoji`);
}
if (failures.length) finish();

// 2. The page in Chrome.
function findChrome() {
  return [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'
  ].filter(Boolean).find(p => fs.existsSync(p));
}

// The same page _layouts/game.html renders, without the site around it.
function pageHtml() {
  const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const styles = (meta.styles || []).map(h => `<link rel="stylesheet" href="${esc(h)}" crossorigin="anonymous">`).join('\n');
  const scripts = (meta.scripts || []).map(s => `<script src="${esc(s)}" crossorigin="anonymous"></script>`).join('\n');
  const map = Object.keys(importmap).length ? `<script type="importmap">${JSON.stringify({ imports: importmap })}</script>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Game check</title>
${styles}
<link rel="stylesheet" href="/assets/game/game.css">
<style>body{margin:0;padding:16px;background:#111;color:#eee;font-family:sans-serif}</style>
</head><body>
<div class="game-stage" id="game-stage">
${markup}
</div>
<div style="height:1200px"></div>
${scripts}
${map}
<script${meta.module ? ' type="module"' : ''} src="/assets/game/main.js"></script>
</body></html>`;
}

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.glsl': 'text/plain', '.txt': 'text/plain', '.woff2': 'font/woff2'
};

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (url === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(pageHtml()); return; }
    // The game's files from --root; anything else (site audio and so on) from the repository.
    for (const base of [ROOT, REPO]) {
      const file = path.join(base, url);
      if (file.startsWith(base) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
        res.end(fs.readFileSync(file));
        return;
      }
    }
    res.writeHead(404); res.end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Compares two PNG screenshots in the page itself, which can decode them.
// Returns how much of the first is not its most common colour, how many
// colours it has, and how many pixels changed between the two.
async function compare(page, a, b) {
  return page.evaluate(async (a, b) => {
    const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/png;base64,' + src; });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const w = 400, h = Math.max(1, Math.round(ia.height * 400 / ia.width));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(ia, 0, 0, w, h); const da = x.getImageData(0, 0, w, h).data;
    x.clearRect(0, 0, w, h); x.drawImage(ib, 0, 0, w, h); const db = x.getImageData(0, 0, w, h).data;
    const counts = new Map();
    let changed = 0;
    for (let i = 0; i < da.length; i += 4) {
      const key = (da[i] >> 4) << 8 | (da[i + 1] >> 4) << 4 | (da[i + 2] >> 4);
      counts.set(key, (counts.get(key) || 0) + 1);
      if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 30) changed++;
    }
    const top = Math.max(...counts.values());
    return { varied: 1 - top / (w * h), colours: counts.size, changed };
  }, a, b);
}

async function shoot(stage) {
  return stage.screenshot({ encoding: 'base64', captureBeyondViewport: false });
}

async function framesPerSecond(page) {
  return page.evaluate(() => new Promise(done => {
    let n = 0; const end = performance.now() + 2000;
    const tick = t => { n++; if (t < end) requestAnimationFrame(tick); else done(n / 2); };
    requestAnimationFrame(tick);
  }));
}

async function moving(page, stage) {
  const a = await shoot(stage); await sleep(700);
  const b = await shoot(stage); await sleep(700);
  const c = await shoot(stage);
  const ab = await compare(page, a, b);
  const bc = await compare(page, b, c);
  return { look: ab, moved: Math.max(ab.changed, bc.changed) >= 20, last: c };
}

async function playAt(browser, origin, view) {
  const label = view.name;
  const errors = [];
  const page = await browser.newPage();
  await page.setViewport(view.viewport);
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:')) return req.continue();
    let host = '';
    try { host = new URL(u).hostname; } catch (e) { /* not a URL */ }
    if (HOSTS.includes(host) && u.startsWith('https:')) return req.continue();
    errors.push(`request to a host that is not allowed: ${u.slice(0, 160)}`);
    req.abort('blockedbyclient');
  });
  page.on('pageerror', e => errors.push('page error: ' + (e.message || String(e)).split('\n')[0]));
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const loc = msg.location && msg.location();
    errors.push('console error: ' + msg.text().slice(0, 300) + (loc && loc.url ? ` (${loc.url.replace(origin, '')})` : ''));
  });
  page.on('requestfailed', req => {
    const why = req.failure() && req.failure().errorText;
    if (why === 'net::ERR_BLOCKED_BY_CLIENT') return;
    errors.push(`request failed: ${req.url().replace(origin, '')} (${why})`);
  });
  page.on('response', res => { if (res.status() >= 400) errors.push(`HTTP ${res.status()}: ${res.url().replace(origin, '')}`); });
  page.on('dialog', d => { errors.push(`the page opened a ${d.type()} dialog`); d.dismiss().catch(() => {}); });

  const say = m => fail(`${label}: ${m}`);
  try {
    await page.goto(origin + '/', { waitUntil: 'load', timeout: 45000 });
    await sleep(2000);
    if (errors.length) return; // broken on load: no need to play it

    const stage = await page.$('#game-stage');
    const box = stage && await stage.boundingBox();
    if (!box || box.width < 280 || box.height < 150) {
      say(`the game area is ${box ? Math.round(box.width) + ' by ' + Math.round(box.height) : 'missing'}; it needs to be at least 280 by 150`);
      return;
    }

    let m = await moving(page, stage);
    if (m.look.varied < 0.01 || m.look.colours < 3) say('the game area is blank after loading');
    if (!m.moved) say('nothing in the game area moved on its own in the two seconds after loading');
    const fps = await framesPerSecond(page);
    if (fps < 5) say(`the page draws ${fps} frames a second; it is stuck or far too slow`);

    // Left alone, it keeps playing itself.
    await sleep(view.touch ? 1500 : 8000);
    m = await moving(page, stage);
    if (m.look.varied < 0.01 || m.look.colours < 3) say('the game area went blank while it was left running');
    if (!m.moved) say('the game stopped moving while it was left running with no input');

    // Input. Each of these must leave the game running without an error.
    const cx = box.x + box.width / 2, cy = box.y + Math.min(box.height, view.viewport.height - box.y) / 2;
    if (view.touch) {
      await page.touchscreen.tap(cx, cy);
      await page.touchscreen.touchStart(cx, cy);
      await page.touchscreen.touchMove(cx + 40, cy - 60);
      await page.touchscreen.touchMove(cx - 40, cy + 60);
      await page.touchscreen.touchEnd();
    } else {
      await page.mouse.click(cx, cy);
      await page.mouse.move(cx - 100, cy - 60);
      await page.mouse.down();
      await page.mouse.move(cx + 100, cy + 60, { steps: 8 });
      await page.mouse.up();
      const scrollBefore = await page.evaluate(() => window.scrollY);
      for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'Enter', 'KeyP', 'KeyP']) {
        await page.keyboard.down(key); await sleep(120); await page.keyboard.up(key);
      }
      const scrollAfter = await page.evaluate(() => window.scrollY);
      if (scrollAfter !== scrollBefore) say('keys pressed while playing scrolled the page');
    }
    const startUrl = page.url();
    const buttons = await page.$$('#game-stage button:not([disabled])');
    for (const b of buttons) {
      const visible = await b.boundingBox();
      if (!visible) continue;
      await b.click().catch(() => {});
      await sleep(250);
      if (page.url() !== startUrl) { say('a button navigated away from the page'); break; }
    }
    if (page.url() !== startUrl) await page.goto(startUrl, { waitUntil: 'load' });

    // After all that, it is still a working page. It may be paused or
    // waiting for the player, so this asks for no movement, only that it
    // still shows something and still draws.
    await sleep(1000);
    m = await moving(page, stage);
    if (m.look.varied < 0.01 || m.look.colours < 3) say('the game area went blank after input');
    const fpsAfter = await framesPerSecond(page);
    if (fpsAfter < 5) say(`after input the page draws ${fpsAfter} frames a second; it is stuck or far too slow`);

    if (view.touch) {
      const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      if (wide[0] > wide[1] + 1) say(`the page is ${wide[0]} pixels wide on a ${wide[1]}-pixel phone screen`);
    } else {
      const result = await page.evaluate(async () => {
        const G = window.Game;
        if (!G || typeof G.selfTest !== 'function') return { none: true };
        try {
          const out = await Promise.race([G.selfTest(), new Promise((_, no) => setTimeout(() => no(new Error('selfTest took over 30 seconds')), 30000))]);
          return { out: Array.isArray(out) ? out.map(String) : [] };
        } catch (e) { return { threw: String(e && e.message || e) }; }
      });
      if (result.threw) say(`window.Game.selfTest() threw: ${result.threw}`);
      for (const f of result.out || []) say(`selfTest: ${f}`);
      if (result.none) console.log('note: the game defines no window.Game.selfTest(), so only the page itself was checked');
    }

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      fs.writeFileSync(path.join(SHOTS, `${label}.png`), Buffer.from(m.last, 'base64'));
    }
  } finally {
    for (const e of errors) say(e);
    await page.close();
  }
}

async function run() {
  let puppeteer;
  try { puppeteer = require('puppeteer-core'); } catch (e) { cannotRun('puppeteer-core is not installed; run: npm install --prefix ghost'); }
  const chrome = findChrome();
  if (!chrome) cannotRun('no Chrome found; set CHROME_PATH');
  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  // Software WebGL, as Chromium documents for machines without a GPU.
  // A busy Mac can take longer than Puppeteer's 30 seconds to start Chrome.
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    timeout: 120000,
    args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio']
  }).catch(e => cannotRun('Chrome did not start: ' + String(e && e.message || e).split('\n')[0]));
  try {
    await playAt(browser, origin, { name: 'desktop', viewport: { width: 1100, height: 800 } });
    if (failures.length) return; // the phone would only repeat the desktop's failures
    await playAt(browser, origin, { name: 'phone', touch: true, viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
  } finally {
    await browser.close();
    server.close();
  }
}

run().then(finish, e => { fail('the check itself failed: ' + (e && e.stack ? e.stack.split('\n').slice(0, 2).join(' | ') : e)); finish(); });
