// PetrolMeets · unbundle step (runs at the end of build.mjs on every deploy).
//
// The design tool exports each page as ONE self-unpacking HTML file: every script, font and image is base64'd
// into a JSON "manifest", and a loader decodes it all in the browser, then swaps in the real page. That means
// every page re-downloads the same ~1 MB (React, MapLibre, Supabase, the dc runtime, fonts) with nothing cached
// between pages or visits, and phones spend 1-2 s decoding before anything paints.
//
// This step does the unpacking once, at build time:
//   - every embedded asset is written to /_b/<content-hash>.<ext> (shared across pages, cached for a year),
//   - the page's real HTML (the "template") is written in place of the loader, pointing at those files,
//   - window.__resources maps the CDN URLs the runtime asks for (React etc.) to the local copies.
// The dc runtime already supports this mode (it falls back to fetch() when there is no in-memory blob, and
// boots on DOMContentLoaded). The committed files in deploy/ stay as exported; only the build output changes.
// Also applies site-wide fixes the export can't carry: <html lang="en">, a real <title>/description where missing.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { HDR_CSS, HDR_VARS, VT_CSS, SPEC, MENU_JS, header } from './site-header.mjs';

const EXT = {
  'text/javascript': 'js', 'application/javascript': 'js', 'text/css': 'css', 'text/html': 'html', 'application/json': 'json',
  'font/woff2': 'woff2', 'font/woff': 'woff', 'font/otf': 'otf', 'font/ttf': 'ttf', 'image/webp': 'webp', 'image/png': 'png',
  'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'image/avif': 'avif',
};
const block = (s, type) => {
  const m = s.match(new RegExp('<script type="__bundler/' + type + '"[^>]*>([\\s\\S]*?)</script>'));
  return m ? JSON.parse(m[1]) : null;
};
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? (n === '_b' ? [] : walk(p)) : [p]; });
const escAttr = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Fallback titles/descriptions for pages whose export has none (path relative to deploy/, no trailing index.html).
const META = {
  'privacy/': ['Privacy Policy · PetrolMeets', 'How PetrolMeets collects, uses and protects your information.'],
  'terms/': ['Terms of Service · PetrolMeets', 'The terms for using PetrolMeets, the Central Texas car meet map.'],
  'guidelines/': ['Community Guidelines · PetrolMeets', 'How to keep PetrolMeets meets safe, legal and welcoming.'],
  'garage/': ['My Garage · PetrolMeets', 'Your saved meets, crews and cars on PetrolMeets.'],
  'my-ride/': ['My Ride · PetrolMeets', 'Your car profile on PetrolMeets.'],
  'go/': ['Directions · PetrolMeets', 'Directions to a car meet on PetrolMeets.'],
};

const PUBLIC = new Set(['', 'privacy/', 'terms/', 'guidelines/']), POLICY = new Set(['privacy/', 'terms/', 'guidelines/']);
const APP_PAGES = new Set(['app/', 'garage/', 'my-ride/']);
const CTA_DEFAULT = { href: '/#newsletter', label: 'Get the weekly' };
export function unbundle(ROOT, { seo } = {}) {
  const OUT = join(ROOT, '_b'); mkdirSync(OUT, { recursive: true });
  const written = new Map(); let pages = 0, before = 0, after = 0;
  const save = (bytes, ext) => {
    const h = createHash('sha256').update(bytes).digest('hex').slice(0, 16), name = h + '.' + ext;
    if (!written.has(name)) { if (!existsSync(join(OUT, name))) writeFileSync(join(OUT, name), bytes); written.set(name, bytes.length); }
    return '/_b/' + name;
  };
  for (const file of walk(ROOT).filter(f => f.endsWith('.html'))) {
    const src = readFileSync(file, 'utf8');
    if (!src.includes('<script type="__bundler/manifest"')) continue;
    const manifest = block(src, 'manifest'), ext = block(src, 'ext_resources') || [], order = block(src, 'page_order') || [];
    let tpl = block(src, 'template');
    if (!manifest || typeof tpl !== 'string') { console.warn('unbundle: skip (unreadable) ' + file); continue; }
    if (order.length) { console.warn('unbundle: skip (nested pages) ' + file); continue; }
    const url = {};
    for (const [uuid, e] of Object.entries(manifest)) {
      let bytes = Buffer.from(e.data, 'base64');
      if (e.compressed) bytes = gunzipSync(bytes);
      url[uuid] = save(bytes, EXT[String(e.mime).split(';')[0].trim()] || 'bin');
    }
    for (const [uuid, u] of Object.entries(url)) tpl = tpl.split(uuid).join(u);
    // Dec 24: the page shell also names /fonts/*.woff2, and the bundle carries the same font files, so phones downloaded
    // Archivo twice. Point the shell at the shared content-hashed copy so each font is fetched once and cached for a year.
    tpl = tpl.replace(/(['"(])\/fonts\/([\w.-]+\.woff2)/g, (m, q, n) => { const f = join(ROOT, 'fonts', n); return existsSync(f) ? q + save(readFileSync(f), 'woff2') : m; });
    // same as the loader: local copies replace CDN files, so SRI/crossorigin no longer apply
    tpl = tpl.replace(/\s+integrity="[^"]*"/gi, '').replace(/\s+crossorigin="[^"]*"/gi, '');
    const res = {}; for (const r of ext) if (url[r.uuid]) res[r.id] = url[r.uuid];
    const rel = relative(ROOT, file).replace(/\\/g, '/').replace(/index\.html$/, '');
    // head extras: resource map first (the runtime reads it at boot), then title/description if the export has none
    let head = '<script>window.__resources=' + JSON.stringify(res).replace(/<\//g, '<\\/') + ';</script>';
    const meta = META[rel];
    if (meta && !/<title>[^<]+<\/title>/i.test(tpl.replace(/<title>Bundled Page<\/title>/i, ''))) head += '<title>' + escAttr(meta[0]) + '</title>';
    if (meta && !/<meta\s+name="description"/i.test(tpl)) head += '<meta name="description" content="' + escAttr(meta[1]) + '">';
    if (rel === '' && seo) head += seo.head || '';
    // after <meta charset> when the export has one (it must stay in the first bytes), else right after <head>
    const ho = tpl.match(/<meta\s+charset=[^>]*>/i) || tpl.match(/<head[^>]*>/i);
    if (ho) tpl = tpl.slice(0, ho.index + ho[0].length) + head + tpl.slice(ho.index + ho[0].length);
    if (rel === '' && seo && seo.body) { const bo = tpl.match(/<body[^>]*>/i); if (bo) tpl = tpl.slice(0, bo.index + bo[0].length) + seo.body + tpl.slice(bo.index + bo[0].length); }
    // accessibility polish the export can't carry: the light-theme "faint" grey failed WCAG contrast (3.1:1 -> 4.6:1),
    // and the emblem next to the Petrol/MEETS wordmark is decorative (its alt text repeated the words beside it)
    tpl = tpl.replace(/#8A8489/gi, '#6F696E').replace(/(<img[^>]*src="\/assets\/pm-emblem-sm\.webp"[^>]*?)alt="PetrolMeets"/g, '$1alt=""');
    // One favicon set on every page (new file names so Google re-fetches the new logo)
    tpl = tpl.replace(/<link[^>]+rel="(?:shortcut )?icon"[^>]*>/gi, '').replace(/<link[^>]+rel="apple-touch-icon"[^>]*>/gi, '');
    tpl = tpl.replace(/<\/head>/i, '<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="48x48" href="/icons/fav-48.png"><link rel="icon" type="image/png" sizes="96x96" href="/icons/fav-96.png"><link rel="icon" type="image/png" sizes="192x192" href="/icons/fav-192.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"></head>');
    // Same page changes as the built pages (cross-fade, header stays put, links fetched ahead) on the public bundled pages,
    // and the site header + menu on the policy pages, which had only a logo (Dec 18).
    if (PUBLIC.has(rel)) tpl = tpl.replace(/<\/head>/i, '<style>' + VT_CSS + '</style>' + SPEC + '</head>');
    if (APP_PAGES.has(rel)) tpl = tpl.replace(/<\/head>/i, '<style>' + VT_CSS + '</style></head>');   // app ↔ garage / my ride / boxes / passport: same fade, no prefetch (signed-in pages)
    if (POLICY.has(rel)) {
      const before = tpl.length;
      tpl = tpl.replace(/<a class="axb" href="\/"[^>]*>[\s\S]*?<\/a>/, '');
      tpl = tpl.replace(/(<div data-pm-scroll="1"[^>]*>)/, '$1' + header('', CTA_DEFAULT).replace('<header class="hd">', '<header class="hd" style="top:0">'));
      tpl = tpl.replace(/<\/head>/i, `<style>${HDR_VARS}${HDR_CSS}</style></head>`).replace(/<\/body>/i, MENU_JS + '</body>');
      if (tpl.length === before) console.warn('unbundle: policy header not added ' + file);
    }
    // language for screen readers, translation and search
    tpl = tpl.replace(/<html(?![^>]*\blang=)([^>]*)>/i, '<html lang="en"$1>');
    writeFileSync(file, tpl);
    pages++; before += src.length; after += tpl.length;
  }
  const assetBytes = [...written.values()].reduce((a, b) => a + b, 0);
  console.log(`unbundle: ${pages} pages, HTML ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(2)} MB, ${written.size} shared assets (${(assetBytes / 1e6).toFixed(1)} MB, cached)`);
}
