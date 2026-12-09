#!/usr/bin/env node
// Design Director render script: screenshots + objective layout audit of one page.
// No dependencies: drives the installed Google Chrome over the DevTools protocol (Node 22+ for global WebSocket).
//
// Usage:
//   node render.mjs <url> [--out <dir>] [--name <label>] [--widths 390,820,1440] [--schemes light,dark] [--wait 1200]
//                   [--cookie-env NAME]   signed-in screens on a localhost dev server: NAME holds "cookie=value"
//                   [--open "<css selector>"] open the matching <details> before the shots (a folded section's open state)
//                   [--click "<css selector>"] click the first match before the shots (a panel, menu or sheet that
//                                      only shows after a click, e.g. --click '#bell'); each shot starts from a fresh load
//
// Writes to <out> (default <kit>/reviews/<date>-<host>/, git-ignored):
//   <name>-<width>-<scheme>-fold.png   first screen, what a visitor sees before scrolling
//   <name>-<width>-<scheme>-full.png   whole page (capped at 9000px tall): for overall rhythm only
//   <name>-<width>-<scheme>-tileN.png  the whole page in readable slices (1000px tall desktop, 1400 phone), to the end:
//                                      read these for detail
//   <name>-audit.json                  measurements per width: fonts (declared and actually drawn), sizes, colors,
//                                      overflow past the real screen width, small tap targets, low-contrast text,
//                                      images without alt, heading outline, meta/social tags, every action and its
//                                      target, console errors (blocked analytics split out)
//   Dark shots are skipped when the page has no dark styles (audit.darkSkipped says so).
//
// Safety: http(s) URLs only; a throwaway Chrome profile (no cookies, no sign-ins); nothing is sent anywhere
// except the page load itself. Pages behind Cloudflare Access need a local dev URL instead.

import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const url = args.find(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'));
const opt = (k, d) => { const i = args.indexOf(`--${k}`); const v = i >= 0 ? args[i + 1] : undefined; return v && !v.startsWith('--') ? v : d; };
if (!url || !/^https?:\/\//i.test(url)) {
  console.error('Usage: node render.mjs <http(s) url> [--out dir] [--name label] [--widths 390,820,1440] [--schemes light,dark]');
  process.exit(2);
}
const today = new Date().toISOString().slice(0, 10);
const host = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '');
// Default: the kit's git-ignored reviews/ folder (screens can show client data; this repo is public).
const out = resolve(opt('out', join(dirname(fileURLToPath(import.meta.url)), 'reviews', `${today}-${host}`)));
const name = (opt('name', new URL(url).pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home')).slice(0, 60);
const widths = opt('widths', '390,820,1440').split(',').map(Number).filter(n => n >= 200 && n <= 3840);
const schemes = opt('schemes', 'light,dark').split(',').filter(s => s === 'light' || s === 'dark');
const wait = Math.min(Number(opt('wait', 1200)) || 1200, 15000);
const openSel = opt('open');
const clickSel = opt('click');
const heights = { 390: 844, 820: 1180, 1440: 900 };
mkdirSync(out, { recursive: true });

const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find(p => existsSync(p));
if (!CHROME) { console.error('Google Chrome not found.'); process.exit(1); }

const profile = mkdtempSync(join(tmpdir(), 'dd-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });

const wsUrl = await new Promise((res, rej) => {
  let buf = '';
  const t = setTimeout(() => rej(new Error('Chrome did not start')), 15000);
  chrome.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) { clearTimeout(t); res(m[0]); } });
});

const ws = new WebSocket(wsUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map(); const listeners = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  else listeners.forEach(f => f(m));
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId }));
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p) => send(m, p, s);
await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable');
// Signed-in screens: --cookie-env NAME reads "name=value" from that environment variable (never from the command line,
// so it doesn't show in ps or shell history) and sets it for the page's host. Local dev addresses only, so a real
// session cookie can't be sent to a live site.
const cookieEnv = opt('cookie-env');
if (cookieEnv) {
  const { hostname } = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) { console.error('--cookie-env works only with a localhost URL.'); process.exit(2); }
  const raw = process.env[cookieEnv] || '';
  const eq = raw.indexOf('=');
  if (eq < 1) { console.error(`${cookieEnv} must hold name=value.`); process.exit(2); }
  await S('Network.setCookie', { name: raw.slice(0, eq), value: raw.slice(eq + 1), url: new URL(url).origin });
}
const consoleErrors = [];
listeners.push(m => {
  if (m.sessionId !== s) return;
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails?.exception?.description?.split('\n')[0] || 'exception');
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') { const e = m.params.entry; const line = `${e.source}: ${e.text}${e.url ? ' (' + e.url.split('?')[0] + ')' : ''}`.slice(0, 240); if (!consoleErrors.includes(line)) consoleErrors.push(line); }
});
const loaded = () => new Promise(r => { const f = m => { if (m.sessionId === s && m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(f), 1); r(); } }; listeners.push(f); setTimeout(r, 20000); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async (file, full) => {
  const p = { format: 'png' };
  if (full) {
    const { cssContentSize: c } = await S('Page.getLayoutMetrics');
    p.captureBeyondViewport = true;
    p.clip = { x: 0, y: 0, width: Math.ceil(c.width), height: Math.min(Math.ceil(c.height), 9000), scale: 1 };
  }
  const { data } = await S('Page.captureScreenshot', p);
  writeFileSync(join(out, file), Buffer.from(data, 'base64'));
  return file;
};
// Readable slices of the full page (a 1440x5000 image gets scaled down until text is unreadable). They run to the end
// of the page: a 9,000px cap once cut a phone page's About section and footer off. MAX_TILES only guards endless pages.
const MAX_TILES = 40;
const tiles = async (base, w) => {
  const { cssContentSize: c } = await S('Page.getLayoutMetrics');
  const th = w >= 800 ? 1000 : 1400, total = Math.min(Math.ceil(c.height), th * MAX_TILES), made = [];
  for (let y = 0, i = 1; y < total; y += th, i++) {
    const { data } = await S('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y, width: w, height: Math.min(th, total - y), scale: 1 } });
    const f = `${base}-tile${i}.png`; writeFileSync(join(out, f), Buffer.from(data, 'base64')); made.push(f);
  }
  return made;
};
// The fonts Chrome actually drew for key text. getComputedStyle only reports the declared family, so a font file with no
// Latin glyphs (a Devanagari-only subset) passed while every letter fell back to a system font.
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-\w+|-apple-system|blinkmacsystemfont|inherit|initial)$/i;
const SAMPLES = [['heading', 'h1'], ['heading', 'h2'], ['button', 'button'], ['button', 'a[class*=btn]'], ['button', 'a[class*=button]'],
  ['body', 'main p'], ['body', 'p']];
const drawnFonts = async () => {
  await S('DOM.enable'); await S('CSS.enable');
  const { root } = await S('DOM.getDocument', { depth: 0 });
  const found = {};
  for (const [kind, selector] of SAMPLES) {
    if (found[kind]) continue;
    const { nodeIds = [] } = await S('DOM.querySelectorAll', { nodeId: root.nodeId, selector }).catch(() => ({}));
    for (const nodeId of nodeIds.slice(0, 5)) {
      const { fonts = [] } = await S('CSS.getPlatformFontsForNode', { nodeId }).catch(() => ({}));
      if (!fonts.length) continue;
      const { computedStyle = [] } = await S('CSS.getComputedStyleForNode', { nodeId });
      const declared = (computedStyle.find(p => p.name === 'font-family')?.value || '').split(',')[0].replace(/["']/g, '').trim();
      const squash = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
      const fallback = !!declared && !GENERIC.test(declared) && !fonts.some(f => squash(f.familyName).includes(squash(declared)));
      found[kind] = { selector, declared, drawn: fonts.map(f => `${f.familyName}${f.isCustomFont ? ' (web font)' : ''} x${f.glyphCount}`), fallback };
      break;
    }
  }
  return found;
};
const ANALYTICS = /googletagmanager\.com|google-analytics\.com|cloudflareinsights\.com|plausible\.io|clarity\.ms|segment\.(io|com)|posthog/i;

// Runs in the page: objective measurements a designer would otherwise eyeball. W = the emulated device width: Chrome's
// phone emulation widens the layout to fit an overflow (innerWidth went 390 -> 509), so innerWidth can't be the yardstick.
const AUDIT = W => `(() => {
  const W = ${W};
  const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0; };
  const parse = c => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const [r,g,b,a=1] = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return {r,g,b,a}; };
  const lum = ({r,g,b}) => { const f = v => { v/=255; return v <= .03928 ? v/12.92 : ((v+.055)/1.055)**2.4; }; return .2126*f(r)+.7152*f(g)+.0722*f(b); };
  // overlay: the text sits in a see-through fixed or sticky bar, so what's behind it is whatever scrolls under it.
  const bgOf = el => { let overlay = false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e), c = parse(cs.backgroundColor); if (c && c.a > .9) return { ...c, overlay }; if (cs.backgroundImage !== 'none') return null; if (cs.position === 'fixed' || cs.position === 'sticky') overlay = true; } return {r:255,g:255,b:255,a:1,overlay}; };
  const texts = [...document.querySelectorAll('body *')].filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1) && vis(el));
  const count = (arr) => Object.entries(arr.reduce((m,k) => (m[k]=(m[k]||0)+1, m), {})).sort((a,b) => b[1]-a[1]);
  const lowContrast = [], lowContrastOverContent = [];
  for (const el of texts) {
    const cs = getComputedStyle(el), fg = parse(cs.color), bg = bgOf(el); if (!fg || !bg) continue;
    const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
    const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700, large = size >= 24 || (bold && size >= 18.66);
    if (ratio < (large ? 3 : 4.5)) (bg.overlay ? lowContrastOverContent : lowContrast).push({ text: el.textContent.trim().slice(0,50), ratio: +ratio.toFixed(2), size, color: cs.color, bg: \`rgb(\${bg.r},\${bg.g},\${bg.b})\` });
  }
  const interactive = [...document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[tabindex]:not([tabindex="-1"])')].filter(vis);
  // Inline links inside running text are exempt (WCAG 2.5.8). Others: under 24px fails unless a 24px circle around it is clear
  // of other targets (approximated by centre distance >= 24); under 44px is a touch advisory (Apple HIG).
  const boxes = interactive.map(el => ({ el, r: el.getBoundingClientRect() }));
  const centre = r => [r.left + r.width / 2, r.top + r.height / 2];
  const inlineLink = el => el.tagName === 'A' && /^(P|LI|TD|DD|SPAN|EM|STRONG|LABEL)$/.test(el.parentElement?.tagName) && (el.parentElement.textContent.trim().length > el.textContent.trim().length + 20);
  const smallTargets = boxes.filter(({el,r}) => (r.width < 44 || r.height < 44) && !inlineLink(el)).map(({el,r}) => {
    const [cx, cy] = centre(r);
    const nearest = Math.round(Math.min(Infinity, ...boxes.filter(b => b.el !== el && !b.el.contains(el) && !el.contains(b.el)).map(b => { const [x, y] = centre(b.r); return Math.hypot(x - cx, y - cy); })));
    const under24 = r.width < 24 || r.height < 24;
    return { text: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().replace(/\\s+/g,' ').slice(0,40), w: Math.round(r.width), h: Math.round(r.height), nearestTargetPx: nearest,
      severity: under24 ? (nearest < 24 ? 'wcag-fail' : 'under-24-but-spaced') : 'touch-advisory-under-44' };
  }).sort((a,b) => ['wcag-fail','under-24-but-spaced','touch-advisory-under-44'].indexOf(a.severity) - ['wcag-fail','under-24-but-spaced','touch-advisory-under-44'].indexOf(b.severity));
  // Elements that end past the screen's right edge and aren't clipped by a scroll or overflow-hidden box (a carousel's
  // off-screen slides are). Only the innermost are listed: those are the ones to fix. Fixed ones are flagged: a fixed
  // menu button past the edge is out of reach.
  const label = el => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/)[0] : '');
  const clipped = el => { for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { if (getComputedStyle(e).overflowX !== 'visible') return true; } return false; };
  const past = [...document.querySelectorAll('body *')].filter(el => vis(el) && el.getBoundingClientRect().right > W + 1 && !clipped(el));
  const pastSet = new Set(past);
  const wide = past.filter(el => ![...el.children].some(c => pastSet.has(c))).slice(0,10)
    .map(el => ({ el: label(el), right: Math.round(el.getBoundingClientRect().right), fixed: getComputedStyle(el).position === 'fixed' }));
  const scrollW = Math.max(document.documentElement.scrollWidth, innerWidth);
  return {
    title: document.title, lang: document.documentElement.lang || null,
    viewportMeta: document.querySelector('meta[name=viewport]')?.content || null,
    pageHeight: document.documentElement.scrollHeight,
    horizontalOverflow: scrollW > W + 1 || wide.length ? { screenWidth: W, layoutWidth: innerWidth, scrollWidth: scrollW, overflowPx: Math.max(0, scrollW - W), elements: wide } : null,
    fontLoadErrors: [...document.fonts].filter(f => f.status === 'error').map(f => f.family.replace(/["']/g, '')),
    fontFamilies: count(texts.map(el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g,'').trim())).slice(0,8),
    fontSizes: count(texts.map(el => getComputedStyle(el).fontSize)).slice(0,15),
    fontWeights: count(texts.map(el => getComputedStyle(el).fontWeight)),
    textColors: count(texts.map(el => getComputedStyle(el).color)).slice(0,12),
    headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(vis).map(h => h.tagName + ' ' + h.textContent.trim().replace(/\\s+/g,' ').slice(0,70)),
    lowContrast: lowContrast.slice(0,20), lowContrastCount: lowContrast.length,
    // Measured against white; the real backdrop is the content scrolling under a see-through bar. Check these in the shots.
    lowContrastOverContent: lowContrastOverContent.slice(0,10),
    smallTapTargets: smallTargets.slice(0,20),
    smallTapTargetCounts: smallTargets.reduce((m,t) => (m[t.severity] = (m[t.severity]||0) + 1, m), {}),
    meta: {
      description: document.querySelector('meta[name=description]')?.content?.slice(0,160) || null,
      ogImage: document.querySelector('meta[property="og:image"]')?.content || null,
      ogTitle: document.querySelector('meta[property="og:title"]')?.content || null,
      themeColor: document.querySelector('meta[name=theme-color]')?.content || null,
      colorSchemeMeta: document.querySelector('meta[name=color-scheme]')?.content || null,
      favicon: document.querySelector('link[rel~=icon]')?.getAttribute('href') || null,
      appleTouchIcon: document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href') || null,
      manifest: document.querySelector('link[rel=manifest]')?.getAttribute('href') || null,
    },
    // Every distinct action on the page and where it goes: for checking the journey (is the main conversion reachable, consistent labels).
    actions: (() => { const seen = new Set(), list = [];
      for (const el of interactive) { if (!el.matches('a[href],button,[role=button]')) continue;
        const text = (el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g,' ').slice(0,50); if (!text) continue;
        const href = el.tagName === 'A' ? el.getAttribute('href') : (el.getAttribute('data-href') || el.getAttribute('aria-controls') || el.getAttribute('onclick')?.slice(0,40) || 'button');
        const key = text + '|' + href; if (seen.has(key)) continue; seen.add(key);
        list.push({ text, href, kind: el.tagName === 'A' ? (/^https?:/.test(href) && !href.includes(location.host) ? 'external' : 'link') : 'button', inNav: !!el.closest('nav,header'), inFooter: !!el.closest('footer') }); }
      return list.slice(0,60); })(),
    imagesWithoutAlt: [...document.images].filter(i => !i.hasAttribute('alt')).map(i => i.currentSrc.split('/').pop().slice(0,60)).slice(0,10),
    unlabeledControls: [...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(i => !i.labels?.length && !i.getAttribute('aria-label') && !i.getAttribute('aria-labelledby')).length,
    respectsReducedMotion: [...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => r.conditionText?.includes('prefers-reduced-motion')); } catch { return false; } }),
    supportsDarkScheme: [...document.styleSheets].some(ss => { try { return [...ss.cssRules].some(r => r.conditionText?.includes('prefers-color-scheme')); } catch { return false; } }) || /dark/.test(document.querySelector('meta[name=color-scheme]')?.content || ''),
  };
})()`;

const audit = { url, date: today, widths: {}, consoleErrors: [], blockedAnalytics: [] };
const files = [];
try {
  for (const w of widths) {
    const h = heights[w] || 900, mobile = w < 600;
    await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await S('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    for (const scheme of schemes) {
      await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      // A click toggles, so each shot needs a fresh page: navigating to the same URL with a #hash would only move the
      // hash and keep the panel open from the last shot, and the click would close it.
      if (clickSel) { const b = loaded(); await S('Page.navigate', { url: 'about:blank' }); await b; }
      const l = loaded(); await S('Page.navigate', { url }); await l; await sleep(wait);
      if (clickSel) { await S('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(clickSel)})?.click()` }); await sleep(wait); }
      if (openSel) await S('Runtime.evaluate', { expression: `document.querySelectorAll(${JSON.stringify(openSel)}).forEach(d => { if ('open' in d) d.open = true; })` });
      // Scroll through once so lazy images and scroll-triggered reveals render, then back to the top. Small steps and a
      // long settle: a screen per 120ms skipped IntersectionObserver reveals and left those sections blank in the tiles.
      await S('Runtime.evaluate', { expression: 'new Promise(async r => { document.documentElement.style.scrollBehavior = "auto"; for (let y = 0; y < document.documentElement.scrollHeight; y += 300) { scrollTo(0, y); await new Promise(t => setTimeout(t, 60)); } scrollTo(0, document.documentElement.scrollHeight); await new Promise(t => setTimeout(t, 1200)); scrollTo(0, 0); setTimeout(r, 300); })', awaitPromise: true });
      files.push(await shot(`${name}-${w}-${scheme}-fold.png`, false));
      files.push(await shot(`${name}-${w}-${scheme}-full.png`, true));
      if (scheme === schemes[0]) {
        files.push(...await tiles(`${name}-${w}-${scheme}`, w));
        const { result } = await S('Runtime.evaluate', { expression: AUDIT(w), returnByValue: true });
        audit.widths[w] = result.value;
        audit.widths[w].drawnFonts = await drawnFonts();
        // A light-only page renders the same in dark: skip those shots instead of doubling the files.
        if (!result.value.supportsDarkScheme && schemes.includes('dark')) { audit.darkSkipped = 'page has no prefers-color-scheme styles or color-scheme meta'; break; }
      }
    }
  }
  for (const e of consoleErrors) (ANALYTICS.test(e) && /ERR_|blocked|refused/i.test(e) ? audit.blockedAnalytics : audit.consoleErrors).push(e);
  writeFileSync(join(out, `${name}-audit.json`), JSON.stringify(audit, null, 2));
  console.log(`Saved to ${out}\n` + [...files, `${name}-audit.json`].map(f => '  ' + f).join('\n'));
} catch (e) {
  console.error('Render failed:', e.message); process.exitCode = 1;
} finally {
  ws.close(); chrome.kill(); await sleep(300); rmSync(profile, { recursive: true, force: true });
}
