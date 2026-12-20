#!/usr/bin/env node
// North Pole Lodge: end-to-end checks, run from a Mac that has joined the Lodge Wi-Fi.
//
//   node run.mjs                         everything, against http://10.0.0.1/
//   node run.mjs --only net,media        just some suites (wifi, net, media, speed, pages, cinema, games, viewers)
//   node run.mjs --url http://127.0.0.1:8080/   another address (the local rehearsal server, for example)
//   node run.mjs --quick                 skip the slow parts (full asset sweep, long playback, two viewers)
//   node run.mjs --headed                watch the browser work
//
// Needs Node 18+ and Google Chrome. Writes report.json, report.txt and screenshots to reports/<time>/.
// Exit code: 0 all passed (warnings allowed), 1 something failed.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { lookup, Resolver } from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------- options
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
let BASE = opt('--url', process.env.LODGE_URL || 'http://10.0.0.1/');
if (!BASE.endsWith('/')) BASE += '/';
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean);
const QUICK = argv.includes('--quick');
const HEADED = argv.includes('--headed');
const SSID = 'North Pole Lodge';
const HOSTNAME = 'northpole.local';
const PI_IP = '10.0.0.1';
const want = (s) => !ONLY.length || ONLY.includes(s);

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.join(path.dirname(new URL(import.meta.url).pathname), 'reports', stamp);
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- reporting
const results = [];
let suite = '';
const C = process.stdout.isTTY ? { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' } : { g: '', r: '', y: '', d: '', b: '', x: '' };
function record(status, name, detail) {
  results.push({ suite, status, name, detail: detail === undefined ? '' : String(detail) });
  const tag = status === 'pass' ? C.g + 'PASS' : status === 'warn' ? C.y + 'WARN' : status === 'info' ? C.d + 'INFO' : C.r + 'FAIL';
  console.log(`  ${tag}${C.x} ${name}${detail !== undefined && detail !== '' ? C.d + '  ' + detail + C.x : ''}`);
}
const pass = (n, d) => record('pass', n, d);
const fail = (n, d) => record('fail', n, d);
const warn = (n, d) => record('warn', n, d);
const info = (n, d) => record('info', n, d);
const check = (ok, n, d) => (ok ? pass(n, d) : fail(n, d));
function begin(name, blurb) { suite = name; console.log(`\n${C.b}${name}${C.x} ${C.d}${blurb}${C.x}`); }

// ---------------------------------------------------------------- http helpers
const url = (p) => new URL(p, BASE).toString();
async function req(p, init = {}, timeoutMs = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try { return await fetch(url(p), { redirect: 'manual', ...init, signal: ctl.signal }); }
  finally { clearTimeout(t); }
}
async function head(p) { const r = await req(p, { method: 'HEAD' }); return r; }
const mb = (n) => (n / 1e6).toFixed(1) + ' MB';
const fmtRate = (bytesPerSec) => (bytesPerSec * 8 / 1e6).toFixed(1) + ' Mbit/s';
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// ---------------------------------------------------------------- library
let LIB = null;
function allTitles(lib) {
  const movies = (lib.movies || []).map((m) => ({ kind: 'movie', ...m }));
  const eps = [];
  for (const s of lib.shows || []) for (const se of s.seasons || []) for (const e of se.episodes || []) eps.push({ kind: 'episode', show: s, ...e });
  return { movies, eps, shows: lib.shows || [] };
}
async function loadLibrary() {
  if (LIB) return LIB;
  const r = await req('media/library.json');
  if (!r.ok) throw new Error('media/library.json answered HTTP ' + r.status);
  LIB = await r.json();
  return LIB;
}

// ================================================================= 1. wifi (macOS)
async function suiteWifi() {
  begin('wifi', 'this Mac\'s link to the Lodge (macOS only, informational unless clearly wrong)');
  if (process.platform !== 'darwin') { info('not macOS: skipped'); return; }
  let sp = '';
  try { sp = execFileSync('system_profiler', ['SPAirPortDataType'], { encoding: 'utf8', timeout: 30000 }); } catch (e) { warn('system_profiler failed', e.message); return; }
  const cur = sp.split('Current Network Information:')[1] || '';
  if (!cur) { fail('Wi-Fi is not connected to any network'); return; }
  const block = cur.split(/Other Local Wi-Fi Networks:/)[0];
  const name = (block.match(/^\s{12}(\S[^\n]*?):\s*$/m) || [])[1];
  const field = (k) => ((block.match(new RegExp(k + ':\\s*([^\\n]+)')) || [])[1] || '').trim();
  const phy = field('PHY Mode'), chan = field('Channel'), rate = field('Transmit Rate'), sig = field('Signal / Noise'), sec = field('Security');
  if (name && name !== '<redacted>') check(name === SSID, `joined "${SSID}"`, `current network: ${name}`);
  else info('network name hidden by macOS (grant Location access to Terminal to see it)');
  if (phy) { (/802\.11n/.test(phy) ? pass : warn)('802.11n link', `PHY mode ${phy}`); }
  if (chan) info('channel', chan);
  let rateNow = rate;
  for (let i = 0; i < 4 && rateNow && !(parseFloat(rateNow) > 0); i++) {
    // macOS reports 0 for a few seconds right after joining; ask again.
    await new Promise((res) => setTimeout(res, 2500));
    try {
      const again = execFileSync('system_profiler', ['SPAirPortDataType'], { encoding: 'utf8', timeout: 30000 });
      rateNow = (((again.split('Current Network Information:')[1] || '').match(/Transmit Rate:\s*([^\n]+)/) || [])[1] || '').trim();
    } catch (e) { break; }
  }
  if (rateNow) {
    const n = parseFloat(rateNow);
    if (!(n > 0)) info('link rate', 'macOS has not measured it yet (reads 0 just after joining)');
    else (n >= 39 ? pass : n >= 20 ? warn : fail)('link rate', `${rateNow} Mbit/s (802.11n single stream peaks at 72; 802.11g at 54)`);
  }
  if (sig) { const dbm = parseInt(sig, 10); (dbm >= -67 ? pass : dbm >= -75 ? warn : fail)('signal strength', `${sig} (better than -67 dBm is comfortable for video)`); }
  if (sec) info('security', sec);
}

// ================================================================= 2. network and server
async function suiteNet() {
  begin('net', 'the Pi answers, names resolve, captive portal and server settings');
  const t0 = Date.now();
  let r;
  try { r = await req(''); } catch (e) { fail('home page reachable at ' + BASE, e.message + (BASE.includes(PI_IP) ? '  (is this Mac on the "' + SSID + '" Wi-Fi?)' : '')); throw new Error('server unreachable'); }
  check(r.status === 200, 'home page answers 200', `HTTP ${r.status} in ${Date.now() - t0} ms`);
  check((r.headers.get('content-type') || '').includes('text/html'), 'home page is HTML', r.headers.get('content-type'));
  const html = await r.text();
  check(html.includes('North Pole Lodge'), 'home page is the North Pole Lodge');

  const gz = await req('', { headers: { 'Accept-Encoding': 'gzip' } });
  check(/gzip/.test(gz.headers.get('content-encoding') || ''), 'pages are sent compressed', gz.headers.get('content-encoding') || 'no Content-Encoding');
  check(/no-cache/.test(gz.headers.get('cache-control') || ''), 'pages are revalidated (new versions show up)', gz.headers.get('cache-control') || 'no Cache-Control');
  const lib = await req('media/library.json');
  check(/no-cache/.test(lib.headers.get('cache-control') || ''), 'library.json is revalidated', lib.headers.get('cache-control') || 'no Cache-Control');

  if (BASE.includes(PI_IP)) {
    const piDns = new Resolver({ timeout: 4000, tries: 2 });
    piDns.setServers([PI_IP]);
    for (const name of [HOSTNAME, 'northpole', 'example.com', 'captive.apple.com']) {
      try { const a = await piDns.resolve4(name); check(a[0] === PI_IP, `the Lodge's DNS answers ${name} with ${PI_IP}`, a.join(', ')); }
      catch (e) { fail(`the Lodge's DNS answers ${name}`, e.code || e.message); }
    }
    try { const a = await lookup(HOSTNAME, { family: 4 }); (a.address === PI_IP ? pass : warn)(`this Mac finds ${HOSTNAME} at ${PI_IP}`, a.address); }
    catch (e) { warn(`${HOSTNAME} does not resolve from this Mac`, e.code + ' (the 10.0.0.1 address still works)'); }
    try {
      const r2 = await fetch(`http://${HOSTNAME}/`, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      check(r2.status === 200, `http://${HOSTNAME}/ serves the Lodge`, 'HTTP ' + r2.status);
    } catch (e) { warn(`http://${HOSTNAME}/ not reachable`, e.message); }
  }

  const PROBES = {
    'hotspot-detect.html': [200, 'Success'], 'library/test/success.html': [200, 'Success'],
    'generate_204': [204, ''], 'gen_204': [204, ''],
    'connecttest.txt': [200, 'Microsoft Connect Test'], 'ncsi.txt': [200, 'Microsoft NCSI'],
    'success.txt': [200, 'success'], 'canonical.html': [200, 'captive-portal'], 'redirect': [302, null],
  };
  const st0 = await req('portal/status');
  const wasWelcomed = st0.ok && (await st0.json().catch(() => ({}))).welcomed;
  const fg = await req('portal/forget');
  check(fg.status === 204, 'welcome-card memory service is running', 'HTTP ' + fg.status + (fg.status === 204 ? '' : ' (lodge-portal.service down? phones will keep popping the card)'));
  for (const p of Object.keys(PROBES)) {
    const c = await req(p);
    const loc = c.headers.get('location') || '';
    check(c.status === 302 && /\/portal\/$/.test(loc), `new device: /${p} pops up the welcome card`, `HTTP ${c.status} ${loc}`);
  }
  const wl = await req('portal/welcome');
  check(wl.status === 204, 'seeing the welcome card is remembered', 'HTTP ' + wl.status);
  for (const [p, [code, body]] of Object.entries(PROBES)) {
    const c = await req(p);
    const txt = c.status === 200 ? await c.text() : '';
    const loc = c.headers.get('location') || '';
    const ok = c.status === code && (body === null ? /10\.0\.0\.1\/$/.test(loc) : txt.includes(body));
    check(ok, `after the card: /${p} answers "all good" (no more pop-ups)`, `HTTP ${c.status}${loc ? ' ' + loc : ''}`);
  }
  const st1 = await req('portal/status');
  const sj = st1.ok ? await st1.json().catch(() => ({})) : {};
  check(sj.welcomed === true, 'this device stays remembered', `remembered by ${sj.device || '?'} for ${sj.remember_hours || '?'} h`);
  if (!wasWelcomed) info('note', 'this Mac is now marked as welcomed, so the pop-up will not appear for it for a week');
  const portal = await req('portal/');
  const ptxt = portal.ok ? await portal.text() : '';
  check(portal.status === 200 && ptxt.includes('North Pole Lodge'), 'welcome page /portal/ is served', 'HTTP ' + portal.status);

  const old = await req('chat');
  check(old.status === 404, 'old Outpost app routes are switched off', `/chat -> HTTP ${old.status}`);
  const missing = await req('no-such-page-' + Date.now());
  check(missing.status === 404, 'unknown paths answer 404', 'HTTP ' + missing.status);
  const trav = await req('media/../../../../etc/passwd');
  check(trav.status !== 200 || !(await trav.text()).includes('root:'), 'no path escape out of the web folders', 'HTTP ' + trav.status);
}

// ================================================================= 3. media files
async function suiteMedia() {
  begin('media', 'library.json is sound and every file it names is there and streamable');
  let lib;
  try { lib = await loadLibrary(); } catch (e) { fail('library.json loads', e.message); return; }
  pass('library.json loads and parses');
  const { movies, eps, shows } = allTitles(lib);
  info('library', `${movies.length} films on ${(lib.shelves || []).length} shelves, ${shows.length} shows with ${eps.length} episodes; generated ${lib.generated || '?'}`);
  check(movies.length > 0, 'the library has films');
  const ids = [...movies, ...eps, ...shows].map((x) => x.id);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  check(!dup.length, 'every id is unique', dup.join(', '));
  const shelfIds = new Set((lib.shelves || []).map((s) => s.id));
  const orphans = movies.filter((m) => shelfIds.size && !shelfIds.has(m.shelf));
  check(!orphans.length, 'every film sits on a listed shelf', orphans.map((m) => m.id).join(', '));

  // every file referenced
  const files = [];
  for (const m of [...movies, ...eps]) {
    files.push({ id: m.id, kind: 'video', p: m.video });
    for (const s of m.subtitles || []) files.push({ id: m.id, kind: 'subtitles', p: s.src });
  }
  for (const m of [...movies, ...shows]) for (const k of ['poster', 'backdrop']) if (m[k]) files.push({ id: m.id, kind: k, p: m[k] });
  for (const e of eps) if (e.thumb) files.push({ id: e.id, kind: 'thumb', p: e.thumb });
  const bad = [];
  let videoBytes = 0;
  await pool(files, 6, async (f) => {
    try {
      const r = await head(f.p);
      const len = +(r.headers.get('content-length') || 0);
      const type = r.headers.get('content-type') || '';
      if (r.status !== 200) bad.push(`${f.p} HTTP ${r.status}`);
      else if (f.kind === 'video' && (!/video\/mp4/.test(type) || len < 1e6)) bad.push(`${f.p} ${type} ${len} bytes`);
      else if (f.kind === 'subtitles' && r.headers.get('content-length') !== null && !r.headers.get('content-encoding') && len < 50) bad.push(`${f.p} is empty`);
      if (f.kind === 'video') videoBytes += len;
    } catch (e) { bad.push(`${f.p} ${e.message}`); }
  });
  check(!bad.length, `all ${files.length} referenced files are present`, bad.length ? `${bad.length} missing or wrong: ${bad.slice(0, 8).join('; ')}${bad.length > 8 ? ' ...' : ''}` : `${mb(videoBytes)} of video`);

  // range + faststart on a sample of videos (all of them unless --quick)
  const vids = [...movies, ...eps];
  const sample = QUICK ? vids.filter((_, i) => i % Math.ceil(vids.length / 6) === 0) : vids;
  const rangeBad = [], startBad = [];
  await pool(sample, 4, async (m) => {
    try {
      const h = await head(m.video);
      const size = +(h.headers.get('content-length') || 0);
      if (!size) return;
      const mid = Math.floor(size * 0.6);
      const r = await req(m.video, { headers: { Range: `bytes=${mid}-${mid + 65535}` } });
      const body = new Uint8Array(await r.arrayBuffer());
      if (r.status !== 206 || body.length !== 65536 || !(r.headers.get('content-range') || '').startsWith(`bytes ${mid}-`)) rangeBad.push(`${m.id} HTTP ${r.status} ${body.length} bytes`);
      if (/gzip|br|zstd/.test(r.headers.get('content-encoding') || '')) rangeBad.push(`${m.id} video is being compressed`);
      const f = await req(m.video, { headers: { Range: 'bytes=0-262143' } });
      const buf = Buffer.from(await f.arrayBuffer());
      const moov = buf.indexOf('moov'), mdat = buf.indexOf('mdat');
      if (moov < 0 || (mdat >= 0 && mdat < moov)) startBad.push(m.id);
    } catch (e) { rangeBad.push(`${m.id} ${e.message}`); }
  });
  check(!rangeBad.length, `seeking works (byte ranges) on ${sample.length} video(s)`, rangeBad.slice(0, 6).join('; '));
  check(!startBad.length, 'videos start without waiting for the whole file (index at the front)', startBad.slice(0, 6).join(', '));

  // subtitles parse
  const subs = [...movies, ...eps].flatMap((m) => (m.subtitles || []).map((s) => s.src)).slice(0, QUICK ? 3 : 40);
  const subBad = [];
  await pool(subs, 4, async (s) => { const r = await req(s); const t = r.ok ? await r.text() : ''; if (!/^﻿?WEBVTT/.test(t) || !/-->/.test(t)) subBad.push(s); });
  if (subs.length) check(!subBad.length, `subtitle files are valid WebVTT (${subs.length} checked)`, subBad.join(', '));

  // bitrate budget per title (from manifest; vault films carry none)
  const heavy = [...movies, ...eps].filter((m) => m.bitrate_kbps && m.bitrate_kbps > 5000);
  check(!heavy.length, 'no title averages above 5 Mbit/s (802.11n budget)', heavy.map((m) => `${m.id} ${m.bitrate_kbps} kbit/s`).join(', '));
  const big = [...movies, ...eps].filter((m) => m.height && m.height > 720);
  check(!big.length, 'nothing is larger than 720p', big.map((m) => m.id).join(', '));
}

// ================================================================= 4. wifi throughput
async function pull(p, start, bytes, deadlineMs) {
  const t0 = Date.now();
  const r = await req(p, { headers: { Range: `bytes=${start}-${start + bytes - 1}` } }, deadlineMs);
  let got = 0;
  const reader = r.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; got += value.length; }
  return { got, ms: Date.now() - t0 };
}
async function suiteSpeed() {
  begin('speed', 'can the Wi-Fi feed one and two viewers at full quality');
  let lib; try { lib = await loadLibrary(); } catch (e) { fail('library.json loads', e.message); return; }
  const { movies, eps } = allTitles(lib);
  const vids = [...movies, ...eps].filter((m) => m.video);
  if (!vids.length) { fail('no videos to test with'); return; }
  const sizes = await pool(vids.slice(0, 12), 4, async (m) => +((await head(m.video)).headers.get('content-length') || 0));
  const pick = vids.slice(0, 12).map((m, i) => ({ m, size: sizes[i] })).filter((x) => x.size > 80e6).sort((a, b) => b.size - a.size);
  if (pick.length < 2) { warn('need two videos over 80 MB for the speed test'); return; }
  const peak = 4.5e6 + 0.16e6; // video maxrate + audio, bits per second
  const avg = Math.max(...vids.map((m) => (m.bitrate_kbps || 0) * 1000), 2.6e6);
  const N = QUICK ? 24e6 : 48e6;

  const one = await pull(pick[0].m.video, Math.floor(pick[0].size * 0.3), N, 120000);
  const r1 = one.got / (one.ms / 1000);
  const ratio1 = (r1 * 8) / peak;
  (ratio1 >= 2 ? pass : ratio1 >= 1.2 ? warn : fail)('one viewer: download speed', `${fmtRate(r1)} = ${ratio1.toFixed(1)}x the busiest moment of the most demanding title`);

  const two = await Promise.all([pull(pick[0].m.video, Math.floor(pick[0].size * 0.5), N, 180000), pull(pick[1].m.video, Math.floor(pick[1].size * 0.5), N, 180000)]);
  const each = two.map((x) => x.got / (x.ms / 1000));
  const worst = Math.min(...each);
  const ratio2 = (worst * 8) / peak;
  (ratio2 >= 1.5 ? pass : ratio2 >= 1.05 ? warn : fail)('two viewers at once: slowest stream', `${fmtRate(each[0])} + ${fmtRate(each[1])}; slowest is ${ratio2.toFixed(1)}x peak, ${((worst * 8) / avg).toFixed(1)}x the average bitrate`);
  info('note', 'this measures this Mac; an older phone further from the Pi will be slower');
}

// ================================================================= browser helpers
let browser = null;
async function getBrowser() {
  if (browser) return browser;
  try { browser = await chromium.launch({ channel: 'chrome', headless: !HEADED, args: ['--autoplay-policy=no-user-gesture-required'] }); }
  catch (e) { browser = await chromium.launch({ headless: !HEADED }); }
  return browser;
}
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
const LAPTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
function watchPage(page, problems) {
  page.on('pageerror', (e) => problems.push('script error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text().slice(0, 200)); });
  page.on('requestfailed', (r) => { const why = (r.failure() || {}).errorText || ''; if (/ABORTED/.test(why) && /\.(mp4|jpe?g|png|webp|vtt)$/.test(r.url())) return; /* cancelled by the page moving on, not a failure */ problems.push('request failed: ' + r.url().replace(BASE, '/') + ' ' + why); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url().replace(BASE, '/')}`); });
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:')) problems.push('reaches outside the Lodge: ' + u); });
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name.replace(/[^a-z0-9-]+/gi, '_') + '.png'), fullPage: false }).catch(() => {});

// ================================================================= 5. every page loads cleanly
async function suitePages() {
  begin('pages', 'every page loads on a phone and a laptop with no errors, no sideways scroll, nothing fetched from outside');
  const b = await getBrowser();
  let gamesList = [];
  try { gamesList = await (await req('games/games.json')).json(); } catch (e) { fail('games/games.json loads', e.message); }
  let lib = null; try { lib = await loadLibrary(); } catch (e) { /* reported in media */ }
  const pages = [['home', ''], ['cinema', 'cinema/index.html'], ['workshop', 'games/index.html'], ['fireside', 'fireside/index.html'], ['welcome', 'portal/']];
  if (lib) {
    const { movies, shows, eps } = allTitles(lib);
    if (movies[0]) pages.push(['watch a film', 'cinema/watch.html?id=' + encodeURIComponent(movies[0].id)]);
    for (const s of shows) pages.push(['show ' + s.title, 'cinema/show.html?id=' + encodeURIComponent(s.id)]);
    if (eps[0]) pages.push(['watch an episode', 'cinema/watch.html?id=' + encodeURIComponent(eps[0].id)]);
  }
  for (const g of gamesList) pages.push(['game ' + g.title, `games/${g.slug}/index.html`]);
  for (const [label, devName, dev] of [['phone', 'phone', PHONE], ['laptop', 'laptop', LAPTOP]]) {
    const ctx = await b.newContext(dev);
    for (const [name, p] of pages) {
      const page = await ctx.newPage();
      const problems = [];
      watchPage(page, problems);
      const t0 = Date.now();
      try {
        const resp = await page.goto(url(p), { waitUntil: 'load', timeout: 45000 });
        await page.waitForTimeout(1200);
        const ms = Date.now() - t0;
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 1) problems.push(`page is ${overflow}px wider than the screen`);
        await shot(page, `page-${devName}-${name}`);
        check(resp && resp.status() === 200 && !problems.length, `${name} (${label})`, problems.length ? problems.slice(0, 4).join(' | ') : `${ms} ms`);
      } catch (e) { fail(`${name} (${label})`, e.message.split('\n')[0]); }
      await page.close();
    }
    await ctx.close();
  }
}

// ================================================================= 6. cinema flows
async function startVideo(page) {
  await page.waitForSelector('video', { timeout: 30000 });
  const box = await page.$('video');
  await box.click({ position: { x: 40, y: 40 } }).catch(() => {});
  await page.waitForTimeout(400);
  await page.evaluate(() => { const v = document.querySelector('video'); if (v.paused) return v.play().catch(() => {}); });
}
async function playFor(page, seconds) {
  return page.evaluate(async (secs) => {
    const v = document.querySelector('video');
    let stalls = 0, firstFrameMs = null; const t0 = performance.now();
    v.addEventListener('waiting', () => { stalls++; });
    const startCT = v.currentTime;
    while (performance.now() - t0 < secs * 1000) {
      if (firstFrameMs === null && !v.paused && v.readyState >= 3 && v.currentTime > startCT) firstFrameMs = Math.round(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 250));
    }
    return { advanced: v.currentTime - startCT, stalls, firstFrameMs, paused: v.paused, w: v.videoWidth, h: v.videoHeight, error: v.error && v.error.code };
  }, seconds);
}
async function suiteCinema() {
  begin('cinema', 'browsing the shelves, playing, seeking, resuming and the next episode, in a real browser');
  let lib; try { lib = await loadLibrary(); } catch (e) { fail('library.json loads', e.message); return; }
  const { movies, eps, shows } = allTitles(lib);
  const b = await getBrowser();
  const ctx = await b.newContext(LAPTOP);
  const page = await ctx.newPage();
  const problems = []; watchPage(page, problems);

  // the library page lists every title
  await page.goto(url('cinema/index.html'), { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => document.querySelectorAll('a[href*="watch.html?id="], a[href*="show.html?id="]').length > 0, null, { timeout: 30000 }).catch(() => {});
  const linked = await page.evaluate(() => [...document.querySelectorAll('a[href*="watch.html?id="], a[href*="show.html?id="]')].map((a) => new URL(a.href).searchParams.get('id')));
  const linkedSet = new Set(linked);
  const missingMovies = movies.filter((m) => !linkedSet.has(m.id)).map((m) => m.title);
  const missingShows = shows.filter((s) => !linkedSet.has(s.id)).map((s) => s.title);
  check(!missingMovies.length, `cinema lists all ${movies.length} films`, missingMovies.slice(0, 6).join(', '));
  if (shows.length) check(!missingShows.length, `cinema lists all ${shows.length} shows`, missingShows.join(', '));
  await shot(page, 'cinema-library');

  // play a film
  const film = movies.find((m) => m.subtitles && m.subtitles.length) || movies[0];
  await page.goto(url('cinema/watch.html?id=' + encodeURIComponent(film.id)), { waitUntil: 'load', timeout: 45000 });
  await startVideo(page);
  const play = await playFor(page, QUICK ? 8 : 15);
  check(play.advanced > (QUICK ? 5 : 11) && !play.error, `"${film.title}" plays`, `${play.advanced.toFixed(1)} s played, first frame after ${play.firstFrameMs} ms, ${play.w}x${play.h}, ${play.stalls} stall(s)`);
  check(play.stalls <= 1, 'no stutter while playing', `${play.stalls} buffering pause(s)`);
  await shot(page, 'cinema-playing');

  // seek far ahead
  const dur = await page.evaluate(() => document.querySelector('video').duration);
  const seekT0 = Date.now();
  await page.evaluate((t) => { document.querySelector('video').currentTime = t; }, dur * 0.62);
  const seeked = await page.waitForFunction((t) => { const v = document.querySelector('video'); return v.readyState >= 3 && Math.abs(v.currentTime - t) < 5 && !v.seeking; }, dur * 0.62, { timeout: 20000 }).then(() => true, () => false);
  check(seeked, 'jumping to 62% works', `${Date.now() - seekT0} ms to resume`);
  const after = await playFor(page, 4);
  check(after.advanced > 2, 'keeps playing after the jump', `${after.advanced.toFixed(1)} s`);

  // captions
  if (film.subtitles && film.subtitles.length) {
    const cues = await page.evaluate(async () => {
      const v = document.querySelector('video'); const t = v.textTracks[0]; if (!t) return -1;
      t.mode = 'showing'; await new Promise((r) => setTimeout(r, 1500)); return t.cues ? t.cues.length : 0;
    });
    check(cues > 10, 'captions load', `${cues} cue(s)`);
  }

  // resume after reload
  await page.evaluate(() => { const v = document.querySelector('video'); v.pause(); });
  await page.waitForTimeout(800);
  const savedAt = await page.evaluate(() => document.querySelector('video').currentTime);
  const stored = await page.evaluate((id) => localStorage.getItem('npl.pos.' + id), film.id);
  check(!!stored, 'viewing position is saved', stored ? stored.slice(0, 80) : 'nothing in npl.pos.' + film.id);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('video', { timeout: 30000 });
  const resumed = await page.waitForFunction((t) => Math.abs(document.querySelector('video').currentTime - t) < 15, savedAt, { timeout: 20000 }).then(() => true, () => false);
  const nowAt = await page.evaluate(() => document.querySelector('video').currentTime);
  check(resumed, 'reopening resumes where you stopped', `stopped at ${Math.round(savedAt)} s, reopened at ${Math.round(nowAt)} s`);

  // episodes: play one and check Up next
  if (eps.length) {
    const show = shows[0];
    const list = show.seasons.flatMap((s) => s.episodes);
    const ep = list[0], next = list[1];
    await page.goto(url('cinema/show.html?id=' + encodeURIComponent(show.id)), { waitUntil: 'load', timeout: 45000 });
    const epLinks = await page.waitForFunction(() => document.querySelectorAll('a[href*="watch.html?id="]').length, null, { timeout: 20000 }).then((h) => h.jsonValue(), () => 0);
    check(epLinks > 0, `${show.title} page lists episodes`, `${epLinks} link(s)`);
    await shot(page, 'cinema-show');
    await page.goto(url('cinema/watch.html?id=' + encodeURIComponent(ep.id)), { waitUntil: 'load', timeout: 45000 });
    await startVideo(page);
    const ep1 = await playFor(page, 6);
    check(ep1.advanced > 3, `${show.title} ${ep.id} plays`, `${ep1.advanced.toFixed(1)} s, ${ep1.w}x${ep1.h}`);
    if (next) {
      await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = v.duration - 6; });
      await page.waitForTimeout(9000);
      const offered = await page.evaluate((nid) => [...document.querySelectorAll('a[href*="watch.html?id="]')].some((a) => new URL(a.href).searchParams.get('id') === nid && a.offsetParent !== null), next.id);
      check(offered, 'Up next offers the next episode at the end', next.id);
      await shot(page, 'cinema-upnext');
    }
  }
  check(!problems.length, 'no errors during the cinema flows', problems.slice(0, 5).join(' | '));
  await ctx.close();
}

// ================================================================= 7. games
async function suiteGames() {
  begin('games', 'each Workshop game loads, starts and runs');
  let list; try { list = await (await req('games/games.json')).json(); } catch (e) { fail('games/games.json loads', e.message); return; }
  const b = await getBrowser();
  for (const dev of [['phone', PHONE], ['laptop', LAPTOP]]) {
    const ctx = await b.newContext(dev[1]);
    for (const g of list) {
      const page = await ctx.newPage();
      const problems = []; watchPage(page, problems);
      try {
        await page.goto(url(`games/${g.slug}/index.html`), { waitUntil: 'load', timeout: 45000 });
        const ok = await page.waitForFunction(() => window.__game && typeof window.__game.state === 'function', null, { timeout: 20000 }).then(() => true, () => false);
        if (!ok) { fail(`${g.title} (${dev[0]})`, 'test hook window.__game never appeared'); await page.close(); continue; }
        const before = await page.evaluate(() => String(window.__game.state()));
        const btn = await page.$('button[id*="play" i]:visible:not([id*="again" i])') || await page.$('button[id*="play" i]:visible') || await page.$('button:visible');
        if (btn) await btn.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(1500);
        let after = await page.evaluate(() => String(window.__game.state()));
        if (after === before) { // some games pick a mode first: press the first new visible button
          const b2 = await page.$('button:visible:not([id*="mute" i]):not([id*="pause" i])');
          if (b2) { await b2.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(1500); after = await page.evaluate(() => String(window.__game.state())); }
        }
        // give it input for a couple of seconds
        await page.mouse.click(dev[1].viewport.width / 2, dev[1].viewport.height * 0.6).catch(() => {});
        await page.keyboard.press('Space').catch(() => {});
        await page.keyboard.press('ArrowLeft').catch(() => {});
        await page.waitForTimeout(1500);
        const still = await page.evaluate(() => String(window.__game.state()));
        await shot(page, `game-${dev[0]}-${g.slug}`);
        const started = after !== before;
        check(started && !problems.length, `${g.title} (${dev[0]})`, `${before} -> ${after} -> ${still}${problems.length ? ' | ' + problems.slice(0, 3).join(' | ') : ''}`);
      } catch (e) { fail(`${g.title} (${dev[0]})`, e.message.split('\n')[0]); }
      await page.close();
    }
    await ctx.close();
  }
}

// ================================================================= 8. two people watching at once
async function suiteViewers() {
  begin('viewers', 'two devices play different titles at the same time for a while');
  if (QUICK) { info('skipped with --quick'); return; }
  let lib; try { lib = await loadLibrary(); } catch (e) { fail('library.json loads', e.message); return; }
  const { movies, eps } = allTitles(lib);
  const titles = [...movies.filter((m) => m.bitrate_kbps).sort((a, b) => b.bitrate_kbps - a.bitrate_kbps), ...eps].slice(0, 2);
  if (titles.length < 2) { warn('need two titles'); return; }
  const b = await getBrowser();
  const secs = 45;
  const runs = await Promise.all(titles.map(async (t, i) => {
    const ctx = await b.newContext(i ? PHONE : LAPTOP);
    const page = await ctx.newPage();
    const problems = []; watchPage(page, problems);
    await page.goto(url('cinema/watch.html?id=' + encodeURIComponent(t.id)), { waitUntil: 'load', timeout: 45000 });
    await startVideo(page);
    await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = v.duration * 0.35; });
    const r = await playFor(page, secs);
    await ctx.close();
    return { t, r, problems };
  }));
  for (const { t, r, problems } of runs) {
    const ratio = r.advanced / secs;
    (ratio > 0.9 && r.stalls <= 1 ? pass : ratio > 0.75 ? warn : fail)(`viewer watching "${t.title}"`, `${r.advanced.toFixed(0)} of ${secs} s played, ${r.stalls} buffering pause(s)${problems.length ? ' | ' + problems[0] : ''}`);
  }
}

// ================================================================= run
const SUITES = [['wifi', suiteWifi], ['net', suiteNet], ['media', suiteMedia], ['speed', suiteSpeed], ['pages', suitePages], ['cinema', suiteCinema], ['games', suiteGames], ['viewers', suiteViewers]];
console.log(`${C.b}North Pole Lodge checks${C.x}  target ${BASE}  ${QUICK ? '(quick) ' : ''}reports in ${OUT}`);
const started = Date.now();
for (const [name, fn] of SUITES) {
  if (!want(name)) continue;
  try { await fn(); }
  catch (e) {
    fail(`${name} suite stopped`, e.message.split('\n')[0]);
    if (name === 'net' && /unreachable/.test(e.message)) break;
  }
}
if (browser) await browser.close();
const n = (s) => results.filter((r) => r.status === s).length;
const summary = `${n('pass')} passed, ${n('warn')} warning(s), ${n('fail')} failed in ${Math.round((Date.now() - started) / 1000)} s`;
console.log(`\n${n('fail') ? C.r : C.g}${C.b}${summary}${C.x}`);
if (n('fail')) for (const r of results.filter((x) => x.status === 'fail')) console.log(`  ${C.r}x${C.x} [${r.suite}] ${r.name}${r.detail ? '  ' + C.d + r.detail + C.x : ''}`);
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ target: BASE, when: new Date().toISOString(), summary, results }, null, 1));
fs.writeFileSync(path.join(OUT, 'report.txt'), results.map((r) => `${r.status.toUpperCase().padEnd(4)} [${r.suite}] ${r.name}${r.detail ? '  -- ' + r.detail : ''}`).join('\n') + '\n\n' + summary + '\n');
console.log(`${C.d}report: ${path.join(OUT, 'report.txt')}${C.x}`);
process.exit(n('fail') ? 1 : 0);
