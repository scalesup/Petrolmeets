// PetrolMeets · static site build (runs on Netlify on every deploy, every hour, and right after a post is published).
// Reads public data from Supabase and writes real HTML pages Google can read:
//   /meets/            this week's meets      /meets/<slug>/   one page per meet (Event schema)
//   /news/             flip-through MAGAZINE  /news/<slug>/    one page per story (BlogPosting schema)
//   /sitemap.xml  /rss.xml (news)  /meets/rss.xml (upcoming meets)  /robots.txt
// It also puts real titles, descriptions and a list of meets into deploy/index.html for crawlers.
// No npm packages. Node 18+. Needs supabase/083_store_only_seo.sql.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { HDR_CSS, VT_CSS, SPEC, MENU_JS, header as siteHeader } from './site-header.mjs';
import { unbundle } from './unbundle.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'deploy');
const SITE = 'https://petrolmeets.com';
const SB = 'https://mgzzwhbagkaevycuzuuz.supabase.co';
const KEY = 'sb_publishable_0uVcsppq6UV7Bj7aulIgIw_fai07dgC';
const TZ = 'America/Chicago';

const rpc = async (fn, body = {}) => {
  const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { console.warn('rpc ' + fn + ' → ' + r.status + ' ' + (await r.text()).slice(0, 200)); return null; }
  return r.json();
};
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xml = esc;
const put = (rel, body) => { const p = join(ROOT, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body); };
const fmt = (d, o) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }).format(new Date(d));
const day = d => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
const time = d => fmt(d, { hour: 'numeric', minute: '2-digit' });
const iso = d => new Date(d).toISOString();
// Dec 15: meets with no published time ("time TBA") show "See host" instead of a clock time
const tm = m => m && m.time_tbd ? 'See host' : time(m.starts_at);
const ymdLocal = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
// Scene tags are stored lowercase (supabase 146); show them nicely
const SCENE_SHORT = { jdm: 'JDM', euro: 'Euro', exotic: 'Exotic', classic: 'Classic', muscle: 'Muscle', trucks: 'Trucks', offroad: 'Off-road', bikes: 'Bikes', drift: 'Drift', stance: 'Stance', luxury: 'Luxury', lowrider: 'Lowrider' };
const sceneLabel = x => { const k = String(x).toLowerCase(); return SCENE_SHORT[k] || (k.charAt(0).toUpperCase() + k.slice(1)); };
const realScenes = m => (m.scenes || []).filter(x => !/^all$/i.test(String(x)));
const NOTICE = { cancelled: 'Canceled', postponed: 'Rain delay / postponed', moved: 'New location', time_changed: 'Time changed', full: 'Full' };
const noticeOf = m => m.status === 'cancelled' ? 'cancelled' : m.notice || '';
// Metro = within ~50 miles of downtown Austin. Farther meets still get a page, but sit under "Road trips".
const HQ = [30.2672, -97.7431], METRO_MI = 50;
const miles = m => { const a = +m.lat, b = +m.lng; if (!Number.isFinite(a) || !Number.isFinite(b)) return 0; const r = x => x * Math.PI / 180, dA = r(a - HQ[0]), dB = r(b - HQ[1]); const h = Math.sin(dA / 2) ** 2 + Math.cos(r(HQ[0])) * Math.cos(r(a)) * Math.sin(dB / 2) ** 2; return 7917.6 * Math.asin(Math.sqrt(h)); };
const inMetro = m => miles(m) <= METRO_MI;
const endOf = m => m.ends_at || new Date(new Date(m.starts_at).getTime() + 4 * 36e5).toISOString();
const ORG = { '@type': 'Organization', '@id': SITE + '/#org', name: 'PetrolMeets', url: SITE + '/', logo: SITE + '/icons/icon-512.png', email: 'info@petrolmeets.com',
  areaServed: [{ '@type': 'City', name: 'Austin', containedInPlace: { '@type': 'State', name: 'Texas' } }, { '@type': 'Place', name: 'Central Texas' }],
  sameAs: ['https://x.com/PetrolMeets', 'https://www.instagram.com/petrolmeets', 'https://www.tiktok.com/@petrolmeets', 'https://www.facebook.com/profile.php?id=61594763247119'] };
const postUrl = p => (p.sponsor ? '/sponsored/' : '/news/') + p.slug + '/';
const freeOf = m => /^free$/i.test(String(m.entry || '').trim()) ? true : /\$\s*\d/.test(String(m.entry || '')) ? false : null;
// schema.org PostalAddress from "street, City, Texas 78737, United States" (falls back to the area).
const postal = m => {
  const parts = String(m.address || '').split(',').map(x => x.trim()).filter(Boolean).filter(x => !/^(united states|usa|us)$/i.test(x));
  const out = { '@type': 'PostalAddress', addressRegion: 'TX', addressCountry: 'US' };
  if (parts.length) { const last = parts[parts.length - 1], z = last.match(/\b(\d{5})(?:-\d{4})?\b/);
    if (z) out.postalCode = z[1];
    if (/^(texas|tx)\b/i.test(last) || z) parts.pop();
    if (parts.length) out.addressLocality = parts.pop();
    if (parts.length) out.streetAddress = parts.join(', '); }
  if (!out.addressLocality) out.addressLocality = m.area || 'Austin';
  return out;
};
// schema.org Offer when the price is known: free, or a single "$N" amount.
const offerOf = m => { const f = freeOf(m); if (f === null) return null; const a = String(m.entry || '').match(/\$\s*(\d+(?:\.\d{1,2})?)/);
  return { '@type': 'Offer', price: f ? '0' : a ? a[1] : undefined, priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: SITE + '/meets/' + m.slug + '/' }; };

// ---------- shared page shell (Blaze v4 look · LIGHT / DARK, same as the homepage; choice in localStorage pm-theme) ----------
const CSS = `@font-face{font-family:'Archivo';font-style:normal;font-weight:100 900;font-stretch:62% 125%;font-display:swap;src:url('/fonts/Archivo.woff2') format('woff2')}@font-face{font-family:'Archivo';font-style:italic;font-weight:100 900;font-stretch:62% 125%;font-display:swap;src:url('/fonts/Archivo-Italic.woff2') format('woff2')}@font-face{font-family:'Yellowtail';font-style:normal;font-weight:400;font-display:swap;src:url('/fonts/Yellowtail.woff2') format('woff2')}
*{box-sizing:border-box}
:root{--fill:#B23E08;--bg:#EFECEE;--card:#FAF9FA;--well:#EFECEE;--track:#E4E0E3;--ph:#E2DEE1;--glass:rgba(250,249,250,.88);--ink:#15161A;--mute:#5E5A5E;--faint:#6F696E;--rule:#B8B2B7;--line:rgba(21,22,26,.07);--hot:#B23E08;--orange:#FE5807;--cyan:#22E4FE;--solid:#15161A;--on-solid:#FAF9FA;--hi:#fff;--script:#D24A08;--sh:0 1px 0 #fff inset,3px 4px 0 rgba(60,50,56,.05),8px 18px 34px -18px rgba(60,50,56,.4);--hs-c:3px 3px 0 #22E4FE;--hs-o:3px 3px 0 #FE5807;--hs-script:0 1px 0 #fff,2px 4px 10px rgba(210,74,8,.22);--n-bg:#FFF4D1;--n-ink:#7A5400;color-scheme:light}
html[data-theme=han]{--fill:#D4106F;--bg:#07060D;--card:#13101D;--well:#0C0A14;--track:#1B1727;--ph:#1D1929;--glass:rgba(16,13,26,.84);--ink:#F4F0FA;--mute:#B3ACC4;--faint:#8E88A3;--rule:#4A4361;--line:rgba(255,255,255,.08);--hot:#FF5AA9;--orange:#FF2E88;--solid:#D4106F;--on-solid:#FFFFFF;--fill:#D4106F;--hi:rgba(255,255,255,.07);--script:#22E4FE;--sh:0 1px 0 rgba(255,255,255,.07) inset,8px 18px 34px -18px rgba(0,0,0,.6);--hs-c:0 0 14px rgba(34,228,254,.55),2px 2px 0 #FF2E88;--hs-o:0 0 14px rgba(255,46,136,.6),2px 2px 0 #22E4FE;--hs-script:0 0 10px rgba(34,228,254,.8),0 0 30px rgba(34,228,254,.35);--n-bg:#2B2410;--n-ink:#F5B301;color-scheme:dark}
html[data-theme=han] body{background-image:radial-gradient(70% 45% at 90% -5%,rgba(255,46,136,.14),transparent 60%),radial-gradient(55% 40% at -5% 35%,rgba(34,228,254,.08),transparent 60%);background-attachment:fixed}
body{margin:0;background:var(--bg);color:var(--ink);font-family:Archivo,system-ui,-apple-system,Segoe UI,sans-serif;-webkit-font-smoothing:antialiased;line-height:1.5}
a{color:var(--hot);text-decoration:none}a:hover{color:var(--orange)}:focus-visible{outline:2px solid var(--orange);outline-offset:2px}
.w{max-width:880px;margin:0 auto;padding:0 clamp(16px,4.5vw,28px)}
${HDR_CSS}
.look{flex:none;display:flex;gap:3px;padding:3px;border-radius:11px;background:var(--track);box-shadow:inset 2px 3px 6px rgba(0,0,0,.14)}
.look button{height:44px;padding:0 16px;border:0;border-radius:8px;background:none;color:var(--mute);font:700 16px/1 Archivo,system-ui,sans-serif;cursor:pointer}
.look button[aria-pressed=true]{background:var(--fill);color:#fff}html[data-theme=han] .look button[aria-pressed=true]{background:var(--fill);color:#fff}
.k{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:600;color:var(--mute)}.k:before{content:"";flex:none;width:9px;height:9px;border-radius:50%;background:#22E4FE;box-shadow:0 0 0 4px rgba(34,228,254,.25)}.card .k:before,.tile .k:before{display:none}
.script{font-family:Yellowtail,cursive;font-weight:400;font-size:clamp(36px,5vw,56px);line-height:1;color:var(--script);text-shadow:var(--hs-script);transform:rotate(-3deg);transform-origin:left bottom;display:inline-block;margin:14px 0 -4px}
h1{font-weight:900;font-style:italic;font-stretch:120%;font-size:clamp(34px,6.4vw,64px);line-height:.98;letter-spacing:-.015em;margin:10px 0 16px;text-wrap:balance;text-shadow:var(--hs-c)}
h1.mag{font-stretch:125%;font-size:clamp(52px,11vw,120px);line-height:.9;margin-top:0;text-shadow:var(--hs-o)}
h2{font-weight:900;font-style:italic;font-stretch:125%;font-size:clamp(26px,4vw,40px);line-height:1.05;letter-spacing:-.01em;text-transform:uppercase;margin:52px 0 16px;text-wrap:balance}.post h2{text-transform:none;font-stretch:118%;font-size:clamp(24px,3.4vw,32px)}
.mute{color:var(--mute)}.tick{color:#0B6878;font-weight:800}.card{background:var(--card);border-radius:16px;padding:clamp(16px,2.6vw,22px);box-shadow:var(--sh)}
.row{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px 16px;margin:0}.row dt{color:var(--mute);font-size:16px;font-weight:700;padding-top:2px}.row dd{margin:0}
.btns{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}.btn{min-height:48px;padding:0 18px;display:inline-flex;align-items:center;border-radius:12px;background:var(--cyan);color:#15161A;font-size:16px;font-weight:700;box-shadow:0 1px 0 rgba(255,255,255,.7) inset,0 -3px 0 rgba(0,120,140,.25) inset}.btn:hover{color:#15161A}
.btn.red{background:var(--solid);color:var(--on-solid);box-shadow:none}.btn.line{background:var(--well);color:var(--ink);box-shadow:0 1px 0 var(--hi) inset,0 -2px 0 rgba(0,0,0,.08) inset}
.about{font-size:18px;line-height:1.5;margin:10px 0 4px;max-width:62ch;white-space:pre-line;text-wrap:pretty}
.hu{border-radius:12px;padding:12px 16px;margin:12px 0;background:var(--card);box-shadow:inset 0 0 0 2px var(--orange)}.pk{border-radius:12px;padding:12px 16px;margin:12px 0;background:var(--card)}.pk b{font-size:16px;font-weight:800}.pk dl{margin:6px 0 0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 14px}.pk dt{color:var(--mute);font-weight:600}.pk dd{margin:0;overflow-wrap:anywhere}.hu b{font-size:16px;font-weight:800}.hu div{margin-top:4px;white-space:pre-line;overflow-wrap:anywhere}
.notice{background:var(--n-bg);box-shadow:inset 0 0 0 1.5px #F5B301;border-radius:12px;padding:12px 16px;margin:12px 0}.notice b{color:var(--n-ink);font-size:16px;font-weight:800}
ul.list{list-style:none;padding:0;margin:0;display:grid;gap:12px}ul.list a{display:block;color:var(--ink);transition:transform .2s}ul.list a:hover{transform:translateY(-2px)}ul.list .t{font-weight:700;font-size:19px;letter-spacing:-.01em;margin:4px 0 2px}
ul.list a.mc{display:flex;gap:clamp(14px,3vw,28px);align-items:center;padding:clamp(12px,2vw,16px) clamp(14px,2.4vw,20px) clamp(12px,2vw,16px) clamp(12px,2vw,16px);border-radius:16px;background:var(--card);box-shadow:var(--sh);color:var(--ink);transition:transform .2s ease}ul.list a.mc:hover{transform:translate(2px,-2px);color:var(--ink)}
.mc .dt{flex:none;width:clamp(70px,9vw,90px);display:grid;gap:2px;padding:10px 0 12px;border-radius:12px;background:var(--well);text-align:center;box-shadow:inset 2px 3px 6px rgba(60,50,56,.12),inset -1px -1px 0 var(--hi);border-top:4px solid var(--cyan)}.mc .dw{font-size:16px;font-weight:700;color:var(--mute)}.mc .dn{font-size:clamp(20px,3vw,24px);font-weight:900;font-style:italic;font-stretch:115%}
.mc .bd{flex:1;min-width:0;display:grid;gap:6px}ul.list .mc .t{margin:0;font-size:clamp(17px,2vw,21px);line-height:1.25;text-wrap:pretty}.mc .mt{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:16px;color:var(--mute)}.mc .mt b{font-weight:600;color:var(--ink)}.mc .x{font-size:16px;color:var(--mute)}
.mc .pill{justify-self:start;font-size:16px;font-weight:700;color:#15161A;background:#F5B301;padding:2px 8px;border-radius:6px}.mc .go{flex:none;width:40px;height:40px;border-radius:11px;display:flex;align-items:center;justify-content:center;background:var(--cyan);color:#15161A;font-weight:700;box-shadow:0 1px 0 rgba(255,255,255,.7) inset,0 -2px 0 rgba(0,120,140,.25) inset}@media (max-width:760px){.mc .go{display:none}}
.dash{height:1px;margin:28px 0 0;background:var(--line)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:20px;margin-top:28px}
.tile{display:grid;gap:12px;align-content:start;padding:10px 10px 20px;border-radius:20px;background:var(--card);color:var(--ink);box-shadow:var(--sh);transition:transform .2s}.tile:hover{transform:translateY(-4px);color:var(--ink)}
.tile .ph{aspect-ratio:3/2;border-radius:14px;background:var(--ph) center/cover no-repeat}.tile .k,.tile .t,.tile .d{padding:0 10px}.tile .t{font-size:20px;font-weight:700;line-height:1.25;letter-spacing:-.01em;text-wrap:pretty}.tile .d{font-size:16px;color:var(--mute)}
.tile.lead{grid-column:1/-1}@media (min-width:760px){.tile.lead{grid-template-columns:1.4fr 1fr;align-items:center;padding:12px}.tile.lead .ph{aspect-ratio:16/10}.tile.lead .t{font-size:clamp(26px,3vw,36px);font-weight:900;font-style:italic;font-stretch:115%;line-height:1.05}}
.cover{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:22px;margin:10px 0 26px;box-shadow:0 1px 0 var(--hi) inset,14px 30px 60px -20px rgba(60,50,56,.45)}
.dek{font-size:clamp(18px,2.4vw,22px);line-height:1.45;color:var(--mute);margin:0 0 8px;text-wrap:pretty}
.post{font-size:18px;line-height:1.7;color:var(--ink)}.post>p:first-child:first-letter{float:left;font-weight:900;font-style:italic;font-size:4.2em;line-height:.8;padding:.06em .1em 0 0;color:var(--orange)}
.post img{max-width:100%;border-radius:14px}.post h2,.post h3{color:var(--ink)}.post h3{font-size:22px;font-weight:800;margin:32px 0 8px}
.post blockquote{margin:28px 0;padding:4px 0 4px 20px;border-left:4px solid var(--orange);font-size:22px;font-weight:700;font-style:italic;line-height:1.4}
.post figure{margin:28px 0}.post figure img{display:block;width:100%;border-radius:14px}.post figcaption{font-size:16px;color:var(--mute);margin-top:8px}.post figcaption small{color:var(--faint);margin-left:6px}
.post .gal{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:10px;margin:28px 0}.post .gal figure{margin:0}.post .gal img{aspect-ratio:4/3;object-fit:cover}
.post .pull{margin:36px 0;padding:0;border:0;font-weight:900;font-style:italic;font-stretch:115%;font-size:clamp(26px,4vw,36px);line-height:1.1;text-transform:uppercase;color:var(--ink)}.post .pull:before{content:"“";display:block;color:var(--orange);font-size:1.6em;line-height:.6}
.post .call{margin:28px 0;padding:18px 20px;border-radius:14px;background:var(--card);box-shadow:var(--sh);font-size:17px;line-height:1.55}.post .call b.h{display:block;font-size:16px;font-weight:800;color:var(--orange);margin-bottom:6px}.post .call p{margin:0 0 8px}.post .call p:last-child{margin:0}
.faq{margin:40px 0 0}.faq details{border-top:1px solid var(--rule);padding:14px 0}.faq summary{cursor:pointer;font-weight:800;font-size:18px}.faq details p{margin:8px 0 0;color:var(--mute)}
.credit{font-size:16px;color:var(--mute);margin:-18px 0 22px}
.ft{margin-top:72px;border-top:1px solid var(--line)}.ft .w{max-width:1320px;padding:44px clamp(16px,4.5vw,28px) 36px;display:grid;gap:22px;justify-items:center;text-align:center}
.ft .fl{display:grid;gap:10px;justify-items:center}.ft .fl img{height:96px;width:auto;filter:drop-shadow(3px 6px 6px rgba(60,50,56,.22))}.ft .fw{display:grid;justify-items:center;line-height:.9}.ft .fw .p{font-family:Yellowtail,cursive;font-size:46px;transform:rotate(-4deg);color:#FE5807;text-shadow:var(--hs-script)}.ft .fw .m{font-weight:900;font-style:italic;font-stretch:125%;font-size:30px;letter-spacing:.02em;color:#22E4FE;text-shadow:1px 1px 0 #0B6878}.ft .es{display:flex;align-items:center;gap:14px;font-size:16px;font-weight:700;letter-spacing:.2em;color:var(--mute)}.ft .es i{width:40px;height:1.5px;background:var(--rule)}.ft nav{display:flex;gap:0 22px;flex-wrap:wrap;justify-content:center;font-size:16px}.ft nav a{color:var(--mute);display:inline-flex;align-items:center;min-height:44px}.ft small{font-size:16px;color:var(--mute)}
/* phone fit: thumb-sized targets, no zoom-on-tap, buttons that line up */
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}a,button{-webkit-tap-highlight-color:transparent}
.ft nav{gap:2px 14px}.ft nav a{display:inline-flex;align-items:center;min-height:44px;padding:0 4px}
.look button{min-width:48px}
@media (max-width:560px){.btns .btn{flex:1 1 104px;justify-content:center;padding:0 6px;text-align:center}.btns.lead .btn:first-child,.btns .btn.ghost{flex-basis:100%}
 .post{font-size:17.5px}.post blockquote{font-size:20px}}
.nl{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 0}.nl input{flex:1 1 220px;min-width:0;height:48px;padding:0 14px;border:0;border-radius:12px;background:var(--well);color:var(--ink);font:16px Archivo,system-ui,sans-serif;box-shadow:inset 2px 3px 6px rgba(0,0,0,.1)}.nl .btn{border:0;cursor:pointer;font-family:inherit}.nl .nlm{flex-basis:100%;margin:0;font-size:16px}.nl .nlm:empty{display:none}
.spon{display:inline-block;background:#FFD400;color:#141414;font-size:14px;font-weight:800;letter-spacing:.04em;padding:4px 9px;border-radius:6px}`;
// Accessibility (WCAG 2.2 AA): skip link, underlined links inside text, focus never hidden under the sticky header.
const A11Y_CSS = `html{scroll-padding-top:96px;scroll-padding-bottom:40px}.pm-skip{position:absolute;left:12px;top:-80px;z-index:100;padding:12px 16px;border-radius:10px;background:var(--solid);color:var(--on-solid)!important;font-weight:700;text-decoration:none}.pm-skip:focus{top:12px}
main p a:not(.btn),main dd a,main li p a,.mute a,.faq a,.post a{text-decoration:underline;text-underline-offset:3px}main:focus{outline:none}
${VT_CSS}`;
const LOOK = '<div class="look" role="group" aria-label="Site look"><button type="button" data-look="oconner" title="Light look">Light</button><button type="button" data-look="han" title="Dark neon look">Dark</button></div>';
const THEME_EARLY = "<script>try{if(localStorage.getItem('pm-theme')==='han')document.documentElement.setAttribute('data-theme','han')}catch(e){}</script>";
const THEME_JS = "<script>(function(){var d=document.documentElement;function sync(){var h=d.getAttribute('data-theme')==='han';document.querySelectorAll('[data-look]').forEach(function(b){b.setAttribute('aria-pressed',String((b.getAttribute('data-look')==='han')===h))});var m=document.querySelector('meta[name=theme-color]');if(m)m.content=h?'#07060D':'#EFECEE'}document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-look]');if(!b)return;var t=b.getAttribute('data-look');if(t==='han')d.setAttribute('data-theme','han');else d.removeAttribute('data-theme');try{localStorage.setItem('pm-theme',t)}catch(x){}sync()});sync()})();</script>";
let CTA = { href: '/#newsletter', label: 'Get the weekly' };
// Dec 29: the app's Magazine tab shows the website magazine in a frame. Inside the app the site's own header and footer
// step aside (the app has its own); a page opened anywhere else looks exactly as before.
const EMBED_EARLY = `<script>try{if(window.self!==window.top&&/^\\/app(\\/|$)/.test(window.top.location.pathname)){document.documentElement.classList.add('pm-embed');var q=new URLSearchParams(location.search).get('app');if(q)sessionStorage.setItem('pm-embed-mode',q);var md=sessionStorage.getItem('pm-embed-mode');if(md==='light')document.documentElement.removeAttribute('data-theme');else if(md)document.documentElement.setAttribute('data-theme','han')}}catch(e){}</script><style>.pm-embed .hd,.pm-embed .ft,.pm-embed .skip{display:none!important}</style>`;
const head = ({ title, desc, path, image, ld, type = 'website', extra = '', on = '' }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${THEME_EARLY}${EMBED_EARLY}
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${SITE}${path}"><meta name="theme-color" content="#EFECEE">
<meta property="og:type" content="${type}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${SITE}${path}"><meta property="og:image" content="${esc(image || SITE + '/og.png')}"><meta property="og:site_name" content="PetrolMeets">
<meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="48x48" href="/icons/fav-48.png"><link rel="icon" type="image/png" sizes="96x96" href="/icons/fav-96.png"><link rel="icon" type="image/png" sizes="192x192" href="/icons/fav-192.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><link rel="alternate" type="application/rss+xml" title="PetrolMeets Magazine" href="${SITE}/rss.xml">
<link rel="preload" href="/fonts/Archivo.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/Archivo-Italic.woff2" as="font" type="font/woff2" crossorigin>${SPEC}
<style>${CSS}
${A11Y_CSS}</style>${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}${extra}</head><body><a class="pm-skip" href="#main">Skip to content</a>
${siteHeader(on, CTA)}`;
const NL_JS = `<script>document.addEventListener('submit',function(e){var f=e.target;if(!f.classList||!f.classList.contains('nl'))return;e.preventDefault();var i=f.querySelector('input'),m=f.querySelector('.nlm'),b=f.querySelector('button'),v=(i.value||'').trim();if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v)){m.textContent='Add a valid email.';i.focus();return}b.disabled=true;m.textContent='One sec…';fetch('${SB}/functions/v1/newsletter',{method:'POST',headers:{'Content-Type':'application/json',apikey:'${KEY}'},body:JSON.stringify({action:'subscribe',email:v,source:'web-'+(location.pathname.split('/')[1]||'home')})}).then(function(r){return r.json()}).then(function(d){if(d&&d.ok){f.innerHTML='<p style=\\'margin:0;font-weight:700\\'>'+(d.already?'You’re already on the list. See you Thursday.':'Check your inbox and tap the link to confirm.')+'</p>'}else{b.disabled=false;m.textContent='Couldn’t sign you up just now. Try again.'}}).catch(function(){b.disabled=false;m.textContent='Couldn’t sign you up just now. Try again.'})});</script>`;
const DMCA = `<a href="https://www.dmca.com/Protection/Status.aspx?ID=f8ce5069-7cc1-415b-8e11-1722fd90bb47" title="DMCA.com Protection Status" class="dmca-badge" target="_blank" rel="noopener"><img src="https://images.dmca.com/Badges/dmca_protected_sml_120n.png?ID=f8ce5069-7cc1-415b-8e11-1722fd90bb47" alt="DMCA.com Protection Status" width="121" height="24" loading="lazy" style="display:block;height:24px;width:121px"></a><script>document.querySelectorAll('a.dmca-badge').forEach(function(a){if(a.href.indexOf('refurl=')<0)a.href+='&refurl='+encodeURIComponent(location.href)})</script>`;
const foot = (cfg) => `<footer class="ft"><div class="w"><div class="fl"><img src="/assets/pm-emblem.png" alt=""><span class="fw"><span class="p">Petrol</span><span class="m">MEETS</span></span><span class="es"><i></i>ESTD 2026<i></i></span></div><nav><a href="/meets/">All meets</a><a href="/plan/">Plan a drive</a><a href="/about/">About</a><a href="/car-meets/this-weekend/">This weekend</a>${HUB.more.filter(([u]) => /\/(car-shows|night-meets)\/$/.test(u)).map(([u, t]) => `<a href="${u}">${esc(t)}</a>`).join('')}<a href="/#promoters">Promoters</a><a href="/news/">Magazine</a><a href="/sponsored/">Sponsored</a><a href="/advertise/">Advertise</a><a href="/rss.xml">RSS</a><a href="/terms/">Terms</a><a href="/privacy/">Privacy</a><a href="/guidelines/">Guidelines</a><a href="/accessibility/">Accessibility</a><a href="/legal/">All policies</a>${cfg.ios ? `<a href="${esc(cfg.ios)}">App Store</a>` : ''}${cfg.android ? `<a href="${esc(cfg.android)}">Google Play</a>` : ''}<a href="mailto:info@petrolmeets.com">info@petrolmeets.com</a></nav><div class="dmca">${DMCA}</div>${LOOK}<small>© ${new Date().getFullYear()} PetrolMeets · Austin, Texas</small></div></footer>${THEME_JS}${MENU_JS}${NL_JS}</body></html>`;
const getApp = cfg => cfg.app_public && (cfg.ios || cfg.android)
  ? `<div class="card"><b style="font-size:19px">Get PetrolMeets on your phone</b><p class="mute" style="margin:6px 0 0">Drive mode, convoys with friends and check-ins live in the app.</p><div class="btns">${cfg.ios ? `<a class="btn" href="${esc(cfg.ios)}">App Store</a>` : ''}${cfg.android ? `<a class="btn" href="${esc(cfg.android)}">Google Play</a>` : ''}</div></div>`
  : `<div class="card"><span class="script" style="font-size:36px;margin:0 0 4px">The weekly</span><div style="font-weight:900;font-style:italic;font-stretch:118%;font-size:22px;line-height:1.1">THE WEEKEND’S MEETS, BEFORE THE WEEKEND.</div><p class="mute" style="margin:8px 0 0">Free. One email every Thursday. The app for iPhone and Android is coming soon.</p><form class="nl" novalidate><label for="nl-e" style="flex-basis:100%;font-weight:700">Your email</label><input id="nl-e" type="email" name="email" required autocomplete="email" placeholder="you@example.com"><button class="btn" type="submit">Get the weekly</button><p class="nlm mute" role="status" aria-live="polite"></p></form></div>`;

// ---------- tiny markdown ----------
// Story markdown: ## headings, lists, **bold**, [links](…), > quotes, plus
//   ![caption](https://… "Photo: @handle") on its own line = photo with caption; several on consecutive lines = gallery
//   > [!pull] text = pull quote · > [!tip] / [!note] / [!warning] text = callout box
const IMG_LINE = /^!\[([^\]]*)\]\((https:\/\/[^)\s"]+)(?:\s+"([^"]*)")?\)$/;
const fig = (m, lazy = true) => `<figure><img src="${esc(m[2])}" alt="${esc(m[1])}"${lazy ? ' loading="lazy"' : ''}>${m[1] || m[3] ? `<figcaption>${esc(m[1])}${m[3] ? `<small>${esc(m[3])}</small>` : ''}</figcaption>` : ''}</figure>`;
function md(src, sponsored) {
  const inl = t => esc(t).replace(/!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, (m, a, h) => `<a href="${h}"${/^https?:\/\/(?!petrolmeets\.com)/.test(h) ? (sponsored ? ' rel="sponsored noopener"' : ' rel="noopener"') : ''}>${a}</a>`)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  return String(src || '').replace(/\r/g, '').trim().split(/\n{2,}/).map(b => {
    const lines = b.trim().split('\n').map(l => l.trim()), imgs = lines.map(l => IMG_LINE.exec(l));
    if (imgs.every(Boolean)) return imgs.length === 1 ? fig(imgs[0]) : `<div class="gal">${imgs.map(m => fig(m)).join('')}</div>`;
    const co = /^>\s*\[!(pull|tip|note|warning)\]\s*/i.exec(b);
    if (co) { const body = b.slice(co[0].length).replace(/^> ?/gm, '').trim(), k = co[1].toLowerCase();
      if (k === 'pull') return `<blockquote class="pull">${inl(body)}</blockquote>`;
      return `<aside class="call"><b class="h">${{ tip: 'TIP', note: 'NOTE', warning: 'HEADS UP' }[k]}</b>${body.split(/\n{2,}|\n/).map(x => '<p>' + inl(x) + '</p>').join('')}</aside>`; }
    if (/^### /.test(b)) return '<h3>' + inl(b.slice(4)) + '</h3>';
    if (/^## /.test(b)) return '<h2>' + inl(b.slice(3)) + '</h2>';
    if (/^\s*[-*] /.test(b)) return '<ul>' + b.split('\n').map(l => '<li>' + inl(l.replace(/^\s*[-*] /, '')) + '</li>').join('') + '</ul>';
    if (/^\s*\d+\. /.test(b)) return '<ol>' + b.split('\n').map(l => '<li>' + inl(l.replace(/^\s*\d+\. /, '')) + '</li>').join('') + '</ol>';
    if (/^> /.test(b)) return '<blockquote>' + inl(b.replace(/^> ?/gm, '')) + '</blockquote>';
    return '<p>' + inl(b).replace(/\n/g, '<br>') + '</p>';
  }).join('\n');
}

const meetDesc = m => {
  const n = noticeOf(m);
  if (m.about) return (n ? NOTICE[n] + ': ' : '') + `${m.title} · ${day(m.starts_at)}${m.time_tbd ? ' (time: see host)' : ' ' + tm(m)}, ${m.area || 'Austin'}. ${String(m.about).replace(/\s+/g, ' ').slice(0, 150)}`;
  return (n ? NOTICE[n] + ': ' : '') + `${m.title} — ${m.kind === 'drive' ? 'a car cruise' : m.kind === 'event' ? 'a car event' : 'a car meet'} on ${day(m.starts_at)}${m.time_tbd ? ' (time: see host)' : ' at ' + tm(m)} in ${m.area || 'Austin'}${realScenes(m).length ? ' · ' + realScenes(m).map(sceneLabel).join(', ') : ''}. Time, place and host on PetrolMeets.`;
};
const appLinks = m => ({ apple: `https://maps.apple.com/?daddr=${m.lat},${m.lng}&q=${encodeURIComponent(m.venue || m.title)}&dirflg=d`, google: `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}&travelmode=driving`, waze: `https://waze.com/ul?ll=${m.lat},${m.lng}&navigate=yes` });

// schema.org Event for a meet: used on its own page and inside host pages (Google needs location etc. wherever an Event appears)
function eventLd(m) {
  const path = '/meets/' + m.slug + '/', n = noticeOf(m), ended = new Date(endOf(m)) < new Date(), free = freeOf(m);
  const status = { cancelled: 'EventCancelled', postponed: 'EventPostponed' }[n] || 'EventScheduled';
  const host = m.org ? { '@type': 'Organization', name: m.org.name || '@' + m.org.handle, ...(/^@?[A-Za-z0-9._]{2,30}$/.test(String(m.org.handle || '')) ? { url: 'https://www.instagram.com/' + String(m.org.handle).replace(/^@/, '') + '/' } : {}) } : null;
  const offer = offerOf(m);
  const img = m.host_image && !m.private ? SB + '/storage/v1/object/public/garage/' + String(m.host_image).split('/').map(encodeURIComponent).join('/') : null;   // the host's own flyer/photo only (Dec 15)
  return { '@type': 'Event', name: m.title, startDate: m.time_tbd ? ymdLocal(m.starts_at) : iso(m.starts_at), endDate: m.time_tbd ? ymdLocal(m.starts_at) : iso(endOf(m)),
    eventStatus: 'https://schema.org/' + status, eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', url: SITE + path, ...(img ? { image: [img] } : {}),
    description: meetDesc(m),
    location: { '@type': 'Place', name: m.private ? (m.area || 'Austin area') : (m.venue || m.address || m.area || 'Austin area'), address: m.private ? { '@type': 'PostalAddress', addressLocality: m.area, addressRegion: 'TX', addressCountry: 'US' } : postal(m),
      ...(m.private ? {} : { geo: { '@type': 'GeoCoordinates', latitude: m.lat, longitude: m.lng } }) },
    ...(host ? { organizer: host, performer: host } : {}),
    ...(free !== null ? { isAccessibleForFree: free } : {}),
    ...(offer && !ended && n !== 'cancelled' ? { offers: { ...offer, validFrom: iso(m.updated_at && new Date(m.updated_at) < new Date(m.starts_at) ? m.updated_at : m.starts_at) } } : {}) };   // no 'InStock' offer on a meet that's over or cancelled
}

function meetPage(m, others, cfg) {
  const path = '/meets/' + m.slug + '/', n = noticeOf(m), ended = new Date(endOf(m)) < new Date(), far = !inMetro(m), free = freeOf(m);
  const shareImg = m.private ? SITE + '/og.png' : `${SB}/functions/v1/og?m=${m.id}`;   // per-meet share card (Supabase 'og' function), Dec 11
  const status = { cancelled: 'EventCancelled', postponed: 'EventPostponed' }[n] || 'EventScheduled';
  const ld = { '@context': 'https://schema.org', ...eventLd(m) };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Meets', item: SITE + '/meets/' }, { '@type': 'ListItem', position: 2, name: m.title, item: SITE + path }] };
  const L = !m.private && Number.isFinite(+m.lat) ? appLinks(m) : null;
  const kindLabel = m.kind === 'drive' ? 'Drive / cruise' : m.kind === 'event' ? 'Event' : 'Car meet';
  return head({ title: `${n ? NOTICE[n] + ': ' : ''}${m.title} · ${fmt(m.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })} · ${m.area || 'Austin'} car meet | PetrolMeets`, desc: meetDesc(m), path, image: shareImg, ld: [ld, crumbs], type: 'event', on: 'meets' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">${esc(kindLabel)} · ${esc(m.area || 'Austin area')}${far ? ' · Road trip, ' + Math.round(miles(m)) + ' mi from Austin' : ''}</div><h1>${esc(m.title)}</h1>`
    + (n ? `<div class="notice" role="status"><b>${esc(NOTICE[n])}</b>${m.notice_note ? `<div style="margin-top:4px">${esc(m.notice_note)}</div>` : ''}</div>` : '')
    + (m.about ? `<p class="about">${esc(m.about)}</p>` : '')
    + (m.headsup && !ended ? `<section class="hu" aria-label="Heads up from the host"><b>Heads up from the host</b>${m.headsup_at ? ` <span class="mute">· ${esc(fmt(m.headsup_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span>` : ''}<div>${esc(m.headsup)}</div></section>` : '')
    + (ended ? `<div class="notice"><b>This meet has ended</b><div style="margin-top:4px">See what’s on next below.</div></div>` : '')
    + `<div class="card"><dl class="row"><dt>When</dt><dd><b>${esc(day(m.starts_at))}</b><br>${m.time_tbd ? 'Time: see host' : esc(tm(m)) + (m.ends_at ? ' – ' + esc(time(m.ends_at)) : '') + ' Central'}</dd>`
    + `<dt>Where</dt><dd>${m.private ? `${esc(m.area || 'Austin area')}<br><span class="mute">Private meet: the host shares the spot with approved guests.</span>` : (m.venue && m.venue !== m.address ? `<b>${esc(m.venue)}</b>${m.address ? '<br>' + esc(m.address) : ''}` : `<b>${esc(m.address || m.venue || '')}</b>`)}</dd>`
    + `<dt>Scene</dt><dd>${realScenes(m).length ? realScenes(m).map(x => { const h = HUB.scene[String(x).toLowerCase()]; return h ? `<a href="${h}">${esc(sceneLabel(x))}</a>` : esc(sceneLabel(x)); }).join(' · ') : 'All cars welcome'}</dd>`
    + (m.entry ? `<dt>Entry</dt><dd>${esc(m.entry)}</dd>` : '')
    + (kbOf(m) ? `<dt>Good to know</dt><dd><b>${esc(kbOf(m))}</b><br><span class="mute">From the host and drivers who went. Low-clearance spots come from drivers’ road reports.</span></dd>` : '')
    + (psOf(m) ? `<dt>Rated</dt><dd><b>${esc(psOf(m))}</b><br><span class="mute">Only drivers who checked in at the meet can rate it.</span></dd>` : '')
    + `<dt>Source</dt><dd>${esc(trustOf(m))}<br><span class="mute">Details can change. This page updates every hour.</span></dd>`
    + (m.org ? `<dt>Host</dt><dd>${HUB.host[hostKey(m)] ? `<a href="${HUB.host[hostKey(m)]}">${esc(m.org.name || '')}</a>` : esc(m.org.name || '')}${tick(m)}${m.org.handle ? ` <a href="https://instagram.com/${esc(String(m.org.handle).replace(/^@/, ''))}" rel="noopener">@${esc(String(m.org.handle).replace(/^@/, ''))}</a>` : ''}</dd>` : '')
    + `</dl>` + (L && !ended && n !== 'cancelled' ? `<div class="btns"><a class="btn" data-ev="directions" href="${esc(L.apple)}">Apple Maps</a><a class="btn" data-ev="directions" href="${esc(L.google)}">Google Maps</a><a class="btn" data-ev="directions" href="${esc(L.waze)}">Waze</a></div>` : '')
    + (!ended ? `<div class="btns"><a class="btn line" data-ev="calendar" href="/cal/meet-${String(m.id).slice(0, 8)}.ics" download="${esc(slugify(m.title) || 'car-meet')}.ics">Add to calendar</a></div>` : '')
    + `<div class="btns"><a class="btn line" href="/?meet=${m.id}">See it on the map</a></div><p class="mute" style="font-size:16px;margin:0">Don’t use your phone while driving.</p></div>`
    + ((pk => pk.length && !ended ? `<section class="pk" style="margin-top:22px" aria-label="Parking"><b>Parking</b><dl>${pk.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>` : '')(m.parking ? [['Park', m.parking.main], ['Overflow', m.parking.overflow], ['Stay out of', m.parking.avoid]].filter(x => x[1]) : []))
    + (m.private ? '' : meetSocial(m, ended))
    + (HUB.area[areaKey(m)] ? `<p style="margin:22px 0 0"><a href="${HUB.area[areaKey(m)]}">More car meets in ${esc(m.area)} →</a></p>` : '')
    + `<h2>${ended ? 'What’s on next around Austin' : 'More meets around Austin'}</h2><ul class="list">${others.map(o => mcard(o, '')).join('')}</ul>`
    + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + meetCounter(m) + foot(cfg);
}

// Dec 31 (155): highlights from earlier dates of the same meet, this meet's photos, and its chat (read only).
// Filled in the browser from public RPCs, so it's always current and stays out of search results. Posting happens in the app.
const meetSocial = (m, ended) => `<section id="pm-social" class="soc" data-id="${m.id}" data-up="${ended ? 0 : 1}" aria-label="Photos and chat" hidden></section>`
  + `<style>.soc{margin-top:26px;display:grid;gap:22px}.soc h2{margin:0 0 4px}.soc .sub{margin:0 0 10px;color:var(--mute)}`
  + `.soc .row{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:thin;padding-bottom:6px}`
  + `.soc .row figure{flex:0 0 min(78%,420px);margin:0;scroll-snap-align:start;position:relative;border-radius:14px;overflow:hidden;aspect-ratio:4/3;background:var(--well)}`
  + `.soc img{width:100%;height:100%;object-fit:cover;display:block}.soc figcaption{position:absolute;left:8px;bottom:8px;padding:3px 10px;border-radius:14px;background:rgba(14,14,13,.72);color:#fff;font-size:16px;font-weight:600}`
  + `.soc .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;border-radius:14px;overflow:hidden}.soc .grid a{display:block;aspect-ratio:1;background:var(--well)}`
  + `.soc .chat{display:grid;gap:8px;max-height:420px;overflow-y:auto}.soc .msg{background:var(--card);border-radius:14px;padding:10px 14px;box-shadow:var(--sh)}.soc .msg p{margin:4px 0 0;overflow-wrap:anywhere}.soc .msg .host{color:var(--hot);font-weight:700}</style>`
  + `<script>(function(){var el=document.getElementById('pm-social');if(!el)return;var id=el.dataset.id,up=el.dataset.up==='1',SB='${SB}',K='${KEY}';`
  + `function rpc(f,b){return fetch(SB+'/rest/v1/rpc/'+f,{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}`
  + `function e(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}`
  + `function img(p){return SB+'/storage/v1/object/public/garage/'+String(p).split('/').map(encodeURIComponent).join('/')}`
  + `function day(d){var o={timeZone:'America/Chicago',month:'short',day:'numeric'};if(new Date(d).getFullYear()!==new Date().getFullYear())o.year='numeric';return new Intl.DateTimeFormat('en-US',o).format(new Date(d))}`
  + `function ago(d){var s=(Date.now()-Date.parse(d))/1e3;return s<3600?Math.max(1,Math.round(s/60))+' min ago':s<86400?Math.round(s/3600)+' h ago':day(d)}`
  + `var app='/app/?meet='+id;Promise.all([up?rpc('meet_highlights',{p_meet:id}):null,rpc('meet_public_album',{p_meet:id})]).then(function(r){var H=r[0]||{},A=r[1],h='';`
  + `var hp=(H.photos||[]);if(hp.length){h+='<div><h2>From past meets</h2><p class="sub">'+(H.dates>1?H.dates+' past dates':H.last_at?'Last time · '+day(H.last_at):'')+'</p><div class="row">'+hp.map(function(p){return '<figure><img src="'+img(p.path)+'" alt="Photo by '+e(p.by)+' from '+day(p.meet_at)+'" loading="lazy" decoding="async"><figcaption>'+day(p.meet_at)+'</figcaption></figure>'}).join('')+'</div></div>'}`
  + `if(A){var ph=A.photos||[],cm=A.comments||[];if(ph.length)h+='<div><h2>Photos · '+ph.length+'</h2><div class="grid">'+ph.slice(0,9).map(function(p){var u=img(p.path);return '<a href="'+u+'" target="_blank" rel="noopener"><img src="'+u+'" alt="Photo by '+e(p.by)+'" loading="lazy" decoding="async"></a>'}).join('')+'</div>'+(ph.length>9?'<p class="sub" style="margin-top:8px">'+(ph.length-9)+' more in the app.</p>':'')+'</div>';`
  + `if(up||cm.length)h+='<div><h2>Chat'+(cm.length?' · '+cm.length:'')+'</h2>'+(cm.length?'<div class="chat">'+cm.slice(-30).map(function(c){return '<div class="msg"><b>'+e(c.by)+'</b>'+(c.host?' <span class="host">Host</span>':'')+' <span class="sub">· '+ago(c.at)+'</span><p>'+e(c.body)+'</p></div>'}).join('')+'</div>':'<p class="sub">No messages yet. Ask the host or drivers going a question in the app.</p>')`
  + `+'<div class="btns"><a class="btn line" href="'+app+'">'+(up?'Join the chat in the app':'Open in the app')+'</a></div></div>'}`
  + `if(h){el.innerHTML=h;el.hidden=false;var c=el.querySelector('.chat');if(c)c.scrollTop=c.scrollHeight}})})()</script>`;

// Anonymous counters for the host's stats on /host/ (Dec 12): a view of this meet page, directions taps, calendar adds. Same random visitor id as the site's page counter; no account, no personal data.
const meetCounter = m => `<script>(function(){if(!/(^|\\.)petrolmeets\\.com$/.test(location.hostname))return;var K='${KEY}';function ev(n){try{var v=localStorage.getItem('pm-vid');if(!v){v=Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem('pm-vid',v)}fetch('${SB}/rest/v1/events',{method:'POST',keepalive:true,headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({name:n,meet_id:'${m.id}',visitor:v,device:innerWidth>=900?'desktop':'mobile'})}).catch(function(){})}catch(e){}}ev('meet_view');document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('[data-ev]');if(a)ev(a.getAttribute('data-ev'))})})();</script>`;

// Trust line: who stands behind a listing (promoter / verified host / how many posts we matched).
const trustOf = m => m.org && m.org.status === 'promoter' ? '★ PetrolMeets Promoter' : m.verified ? '✓ Verified host' : (m.sources || 0) > 1 ? `Matched across ${m.sources} posts` : 'From the host’s post';
// Know-before-you-go tags (host tags, tags 2+ drivers agree on, and low-clearance spots marked on the road nearby).
const kbOf = m => (Array.isArray(m.tags) ? m.tags : []).filter(t => t && t.label).map(t => t.label + (t.host ? ' (host)' : t.auto && t.key === 'lowclear' ? ' (marked nearby)' : '')).join(' · ');
const psOf = m => m.score && m.score.score != null ? `PetrolScore ${m.score.score} · ${m.score.again}% would go again (${m.score.n} ratings)` : m.host_score != null ? `Host PetrolScore ${m.host_score} (${m.host_ratings} ratings)` : '';
const tick = m => m.org && m.org.status === 'promoter' ? ' <span class="tick" title="PetrolMeets Promoter">★</span>' : m.verified ? ' <span class="tick" title="Verified host">✓</span>' : '';

function meetsIndex(all, cfg) {
  const list = all.filter(inMetro), road = all.filter(m => !inMetro(m));
  const groups = []; list.forEach(m => { const k = day(m.starts_at); let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, items: [] }); g.items.push(m); });
  const ld = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: list.slice(0, 50).map((m, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + '/meets/' + m.slug + '/', name: m.title })) };
  return head({ title: 'Car meets in Austin this week | PetrolMeets', desc: `${list.length} car meets, cruises and car shows around Austin, Texas coming up. Cars & coffee, JDM, Euro, trucks and more.`, path: '/meets/', ld, on: 'meets' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">Austin, TX · ${list.length} coming up</div><span class="script">Every car meet in</span><h1 class="mag" style="text-shadow:var(--hs-c)">AUSTIN</h1><div class="btns lead"><a class="btn" href="/#map">Open the map →</a><a class="btn line" href="/calendar/">Add to calendar</a></div>`
    + groups.map(g => `<h2>${esc(g.k)}</h2><ul class="list">${g.items.map(m => mcard(m, [...(m.scenes || []).filter(x => !/^all$/i.test(x)).map(sceneLabel), trustOf(m)].join(' · '))).join('')}</ul>`).join('')
    + (list.length ? '' : '<p>No meets on the map right now. New ones go up every night.</p>')
    + `<h2>Browse</h2><p><a href="/car-meets/this-weekend/">This weekend</a> · <a href="/weekend/">Past weekends</a> · <a href="/car-meets/cars-and-coffee/">Cars and coffee</a>${HUB.more.map(([u, t]) => ` · <a href="${u}">${esc(t)}</a>`).join('')}${Object.entries(HUB.scene).map(([k, u]) => ` · <a href="${u}">${esc(SCENE_NAMES[k])} meets</a>`).join('')}${Object.entries(HUB.area).map(([k, u]) => ` · <a href="${u}">${esc(u.split('/')[2].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))}</a>`).join('')}</p>`
    + (road.length ? `<h2>Road trips</h2><p class="mute" style="margin-top:-6px">Worth the drive: more than ${METRO_MI} miles from Austin.</p><ul class="list">${road.map(m => mcard(m, Math.round(miles(m)) + ' mi from Austin')).join('')}</ul>` : '')
    + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg);
}

const tagOf = p => p.sponsor ? 'Sponsored · ' + p.sponsor.advertiser : (p.tag || 'Feature');
const coverStyle = p => p.cover_url && /^https:\/\//.test(p.cover_url) ? ` style="background-image:url('${esc(p.cover_url).replace(/'/g, '%27')}')"` : '';
const tile = (p, lead) => `<a class="tile${lead ? ' lead' : ''}" href="${esc(postUrl(p))}"><div class="ph"${coverStyle(p)}></div><div style="display:grid;gap:10px"><span class="k">${esc(tagOf(p))} · ${esc(fmt(p.published_at, { month: 'short', day: 'numeric' }))}</span><span class="t">${esc(p.title)}</span>${p.dek ? `<span class="d">${esc(p.dek)}</span>` : ''}</div></a>`;

// "## Question?" headings followed by text become FAQPage answers (needs 2+).
function faqLd(list) { return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: list.map(x => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) }; }
function faqOf(src) {
  const out = []; let q = null, a = [];
  const flush = () => { if (q && a.length) out.push({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.join(' ').replace(/[*_>#`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 1200) } }); q = null; a = []; };
  String(src || '').replace(/\r/g, '').split(/\n{2,}/).forEach(b => { const hm = b.match(/^#{2,3} (.+\?)\s*$/); if (hm) { flush(); q = hm[1].trim(); } else if (/^#/.test(b)) flush(); else if (q) a.push(b.replace(/^\s*[-*\d.]+\s+/gm, '')); });
  flush(); return out.length >= 2 ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: out } : null;
}

let all = [], upcomingAll = [];   // set before story pages are built (related stories, linked meet)
function postPage(p, recent, cfg) {
  const sp = p.sponsor, path = postUrl(p), title = p.seo_title || p.title, desc = p.seo_desc || p.dek || p.title;
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: p.title, description: desc, datePublished: iso(p.published_at), dateModified: iso(p.updated_at || p.published_at),
    author: { '@type': 'Organization', name: p.author || 'PetrolMeets' }, publisher: { '@type': 'Organization', name: 'PetrolMeets', logo: { '@type': 'ImageObject', url: SITE + '/icons/icon-512.png' } },
    mainEntityOfPage: SITE + path, image: [p.cover_url || SITE + '/og.png'], ...(sp ? { sponsor: { '@type': 'Organization', name: sp.advertiser, ...(sp.link ? { url: sp.link } : {}) } } : {}) };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: sp ? 'Sponsored posts' : 'Magazine', item: SITE + (sp ? '/sponsored/' : '/news/') }, { '@type': 'ListItem', position: 2, name: p.title, item: SITE + path }] };
  const faq = Array.isArray(p.faq) && p.faq.length ? faqLd(p.faq) : faqOf(p.body_md);
  const byline = p.byline || p.author || 'PetrolMeets', focus = p.cover_focus && p.cover_focus.x != null ? `;object-position:${+p.cover_focus.x}% ${+p.cover_focus.y}%` : '';
  const rel = (p.related || []).map(s => all.find(x => x.slug === s)).filter(Boolean);
  const meet = p.meet_slug ? (upcomingAll || []).find(m => m.slug === p.meet_slug) : null;
  return head({ title: title + (sp ? ' | Sponsored | PetrolMeets' : ' | PetrolMeets Magazine'), desc, path, image: p.cover_url, ld: [ld, crumbs, ...(faq ? [faq] : [])], type: 'article', on: 'mag' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:40px">` + (sp ? `<p style="margin:0 0 12px"><span class="spon">SPONSORED</span> <span class="mute" style="font-size:16px">Paid partnership with ${esc(sp.advertiser)}. <a href="/sponsored/">All sponsored posts</a></span></p>` : '')
    + `<a href="${sp ? '/sponsored/' : '/news/'}" class="k">${sp ? 'Sponsored post' : 'Magazine · ' + esc(p.kicker || tagOf(p))}</a><h1>${esc(p.title)}</h1>`
    + (p.dek ? `<p class="dek">${esc(p.dek)}</p>` : '')
    + `<p class="mute" style="font-size:16px;font-weight:600;margin:12px 0 0">${esc(byline)} · ${esc(fmt(p.published_at, { month: 'long', day: 'numeric', year: 'numeric' }))}${p.read_time ? ' · ' + p.read_time + ' min read' : ''}</p>`
    + (p.cover_url ? `<img class="cover" src="${esc(p.cover_url)}" alt="${esc(p.cover_alt || '')}" style="${focus}">` + (p.cover_credit ? `<p class="credit">${esc(p.cover_credit)}</p>` : '') : '<div class="dash" style="margin:26px 0 30px"></div>')
    + (sp ? `<p class="mute" style="font-size:16px">This post is paid for by ${sp.link ? `<a href="${esc(sp.link)}" rel="sponsored noopener">${esc(sp.advertiser)}</a>` : esc(sp.advertiser)}. PetrolMeets wrote it with them.</p>` : '')
    + `<article class="post">${md(p.body_md, !!sp)}</article>`
    + (meet ? `<div class="card" style="margin-top:28px"><span class="k">The meet</span><div style="font-size:20px;font-weight:800;margin:4px 0">${esc(meet.title)}</div><p class="mute" style="margin:0">${esc(fmt(meet.starts_at, { weekday: 'long', month: 'short', day: 'numeric' }))} · ${esc(tm(meet))} · ${esc(meet.area || 'Austin')}</p><div class="btns"><a class="btn" href="/meets/${esc(meet.slug)}/">Meet details →</a></div></div>` : '')
    + (Array.isArray(p.faq) && p.faq.length ? `<section class="faq"><h2>Questions</h2>${p.faq.map(x => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('')}</section>` : '')
    + (sp && sp.link ? `<div class="btns"><a class="btn" href="${esc(sp.link)}" rel="sponsored noopener">Visit ${esc(sp.advertiser)} →</a></div>` : '')
    + ((rel.length || recent.length) ? `<h2>${rel.length ? 'Read next' : 'More from the Magazine'}</h2><div class="grid" style="margin-top:0">${(rel.length ? rel : recent).map(r => tile(r)).join('')}</div>` : '')
    + `<div style="margin-top:36px">${getApp(cfg)}</div></main>` + foot(cfg);
}

// /news/ = the flip-through MAGAZINE (monthly issue = cover, weekly release = two-page spread; see supabase/085_magazine.sql).
// The issue data is baked into the page for speed and crawlers, then refreshed live in the browser so a newly published
// spread shows up without waiting for the next site build. Every story still has its own /news/<slug>/ page (listed below the reader).
function newsIndex(posts, cfg, mag, meetsSoon) {
  const data = { issues: (mag && mag.issues) || [], posts: (mag && mag.posts) || {}, sponsors: (mag && mag.sponsors) || { live: [] },
    meets: (mag && mag.meets) || meetsSoon.map(m => ({ title: m.title, starts_at: m.starts_at, area: m.area, slug: m.slug, kind: m.kind, status: m.status })) };
  const has = data.issues.length > 0;
  const boot = `<script src="/assets/magazine.js"></script><script>(function(){var D=${JSON.stringify(data).replace(/</g, '\\u003c')};`
    + `var SB='${SB}',K='${KEY}',el=document.getElementById('pm-mag');`
    + `function rpc(f,b){return fetch(SB+'/rest/v1/rpc/'+f,{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:JSON.stringify(b||{})}).then(function(r){return r.ok?r.json():null})}`
    + `var seen={};function ad(id,k){if(!/petrolmeets\\.com$/.test(location.hostname))return;if(k==='view'){if(seen[id])return;seen[id]=1}rpc('web_ad_count',{p_campaign:id,p_kind:k}).catch(function(){})}`
    + `var O={chrome:250,adCount:ad};if(D.issues.length)PMMag.reader(el,D,O);`
    + `rpc('web_magazine_full').then(function(L){if(!L||!L.issues||!L.issues.length)return;L.meets=L.meets||D.meets;if(JSON.stringify(L.issues)===JSON.stringify(D.issues)&&JSON.stringify(L.sponsors)===JSON.stringify(D.sponsors)&&JSON.stringify(L.meets)===JSON.stringify(D.meets))return;D=L;el.innerHTML='';PMMag.reader(el,D,O);document.getElementById('pm-mag-empty')&&document.getElementById('pm-mag-empty').remove()}).catch(function(){})})()</script>`;
  const newsLd = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'PetrolMeets Magazine', url: SITE + '/news/', description: 'The Austin car scene, one issue a month and a new spread every week.', isPartOf: { '@id': SITE + '/#site' }, publisher: { '@id': SITE + '/#org' },
      mainEntity: { '@type': 'ItemList', itemListElement: posts.filter(p => !p.sponsor).slice(0, 30).map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + postUrl(p), name: p.title })) } },
    { '@context': 'https://schema.org', '@type': 'Blog', name: 'PetrolMeets Magazine', url: SITE + '/news/', inLanguage: 'en-US', publisher: { '@type': 'Organization', name: 'PetrolMeets', url: SITE + '/' },
      blogPost: posts.filter(p => !p.sponsor).slice(0, 20).map(p => ({ '@type': 'BlogPosting', headline: p.title, url: SITE + postUrl(p), datePublished: iso(p.published_at), ...(p.updated_at ? { dateModified: iso(p.updated_at) } : {}) })) }];   // Dec 26
  return head({ title: 'PetrolMeets Magazine: the Austin car scene', desc: 'The Austin car scene, one issue a month and a new spread every week: meet recaps, builds, new spots and guides.', path: '/news/', on: 'mag', ld: newsLd,
      extra: '<style>.pmm-r{margin-top:18px}</style>' })
    + `<main id="main" tabindex="-1" class="w" style="max-width:1400px;padding-top:18px"><div style="display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px 18px"><h1 class="mag" style="font-size:clamp(40px,6vw,68px);margin:0"><span class="script" style="font-size:.62em;margin:0 .2em 0 0">The</span>MAGAZINE</h1>`
    + `<p class="mute" style="margin:0 0 8px;font-size:16px">A new issue every month, a new spread every week. Tap a story to read it.</p></div>`
    + `<div id="pm-mag" tabindex="-1"></div>`
    + (has ? '' : `<div id="pm-mag-empty" class="card" style="margin-top:28px;max-width:880px"><b style="font-size:19px">The first monthly issue is on the way.</b><p class="mute" style="margin:6px 0 0">${posts.length ? 'Every story so far is below. ' : ''}<a href="/#newsletter">Get the weekly</a> and you won’t miss it.</p></div>`)
    + (data.issues.length ? `<p style="margin:22px 0 0;font-size:16px">Every issue: ${data.issues.map(is => `<a href="/news/${esc(is.slug)}/">${esc(issueName(is))}</a>`).join(' · ')}</p>` : '')
    + `<p style="margin:10px 0 0;font-size:16px"><a href="/sponsored/">Sponsored posts from Austin car businesses →</a></p>`
    + (posts.length ? `<h2 style="margin-top:64px">Every story</h2><div class="dash" style="margin-top:0"></div><div class="grid">${posts.map((p, i) => tile(p, i === 0 && !has)).join('')}</div>` : '')
    + `<div style="margin-top:40px;max-width:880px">${getApp(cfg)}</div></main>` + boot + foot(cfg);
}

// /news/YYYY-MM/: one crawlable page per issue (CollectionPage + ItemList), a section per week (#week-N)
const MONTHN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const issueName = is => { const d = new Date(String(is.month || is.slug + '-01') + 'T12:00:00Z'); return MONTHN[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
function issueStories(is, postsBySlug) {
  const out = [];
  (is.spreads || []).forEach(s => (s.pages || []).forEach(pg => (pg.items || []).forEach(it => {
    const t = it.type || 'post'; if ((t === 'post' || t === 'sponsored') && postsBySlug[it.post] && !out.some(o => o.p.slug === it.post)) out.push({ p: postsBySlug[it.post], week: s.week });
  })));
  return out;
}
function issuePage(is, postsBySlug, cfg) {
  const path = '/news/' + is.slug + '/', name = issueName(is), stories = issueStories(is, postsBySlug), c = is.cover || {};
  const ld = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `PetrolMeets Magazine · ${name}`, url: SITE + path, isPartOf: { '@type': 'Periodical', name: 'PetrolMeets Magazine', url: SITE + '/news/' },
    mainEntity: { '@type': 'ItemList', itemListElement: stories.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + postUrl(s.p), name: s.p.title })) } };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Magazine', item: SITE + '/news/' }, { '@type': 'ListItem', position: 2, name, item: SITE + path }] };
  return head({ title: `${name} issue | PetrolMeets Magazine`, desc: (c.headline ? c.headline + '. ' : '') + `Every story in the ${name} issue of the PetrolMeets Magazine: the Austin car scene, week by week.`, path, image: c.cover_image || c.photo_url, ld: [ld, crumbs], on: 'mag' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><a class="k" href="/news/">Magazine · Issue ${String(is.number || 1).padStart(2, '0')}</a><h1>${esc(name)}</h1>`
    + (c.headline ? `<p class="dek">${esc(c.headline)}${c.sub ? ': ' + esc(c.sub) : ''}</p>` : '')
    + `<div class="btns"><a class="btn" href="/news/#${esc(is.slug)}">Flip through the issue →</a></div><div class="dash"></div>`
    + (is.spreads || []).map(s => { const ws = stories.filter(x => x.week === s.week);
        return `<section id="week-${s.week}"><h2>${esc(s.title || 'Week ' + s.week)}</h2>${ws.length ? `<div class="grid" style="margin-top:0">${ws.map(x => tile(x.p)).join('')}</div>` : '<p class="mute">Meets and the weekly map for this week.</p>'}<p style="margin:10px 0 28px"><a href="/news/#${esc(is.slug)}/w${s.week}">Open week ${s.week} in the magazine →</a></p></section>`; }).join('')
    + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg);
}

// /news/preview/?t=<token>: private draft preview (link from bot_mag_preview or the editor). Never indexed.
function magPreview(cfg) {
  const boot = `<script src="/assets/magazine.js"></script><script>(function(){var SB='${SB}',K='${KEY}',el=document.getElementById('pm-mag'),msg=document.getElementById('pv-msg'),t=new URLSearchParams(location.search).get('t')||'';`
    + `function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}`
    + `if(!/^[a-f0-9]{20,64}$/.test(t)){msg.textContent='This preview link is not valid.';return}`
    + `fetch(SB+'/rest/v1/rpc/web_mag_preview',{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:JSON.stringify({p_token:t})}).then(function(r){return r.json()}).then(function(D){`
    + `if(!D||D.error||!D.issues||!D.issues[0]){msg.textContent=(D&&D.error)||'This preview link has expired. Ask for a new one.';return}`
    + `var is=D.issues[0],w=[];(is.spreads||[]).forEach(function(s){var st=s.status==='published'?(s.publish_at&&new Date(s.publish_at)>new Date()?'scheduled '+new Date(s.publish_at).toLocaleString('en-US',{timeZone:'America/Chicago',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'live'):s.status;`
    + `w.push('<li><b>'+esc(s.title||('Week '+s.week))+'</b> · '+esc(st)+((s.warnings||[]).length?'<ul>'+s.warnings.map(function(x){return '<li>'+esc(x)+'</li>'}).join('')+'</ul>':' · no warnings')+'</li>')});`
    + `msg.innerHTML='<b>Issue '+esc(is.slug)+' · cover '+esc(is.status)+'</b><ul style="margin:8px 0 0;padding-left:18px">'+w.join('')+'</ul>';`
    + `PMMag.reader(el,D,{chrome:330})}).catch(function(){msg.textContent='Couldn’t load the preview. Try again.'})})()</script>`;
  return head({ title: 'Magazine preview | PetrolMeets', desc: 'Private magazine preview.', path: '/news/preview/', on: 'mag',
      extra: '<meta name="robots" content="noindex,nofollow"><style>.pmm-r{margin-top:18px}#pv-msg ul ul{margin:4px 0 6px;color:var(--hot)}</style>' })
    + `<main id="main" tabindex="-1" class="w" style="max-width:1400px;padding-top:18px"><div class="notice" style="box-shadow:inset 0 0 0 2px var(--orange)"><span class="spon" style="background:var(--fill);color:#fff">PREVIEW</span> Drafts shown exactly like the live magazine. Not public, and the link expires.<div id="pv-msg" style="margin-top:10px;font-size:14px">Loading the preview…</div></div><div id="pm-mag" tabindex="-1"></div></main>` + boot + foot(cfg);
}

function sponsoredIndex(list, cfg) {
  const ld = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + postUrl(p), name: p.title })) };
  return head({ title: 'Sponsored posts | PetrolMeets', desc: 'Every sponsored post on PetrolMeets: Austin car shops, detailers and businesses, written with PetrolMeets and clearly labelled.', path: '/sponsored/', ld, on: 'mag', ...(list.length ? {} : { extra: '<meta name="robots" content="noindex">' }) })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">Paid partnerships</div><h1>Sponsored posts</h1><p class="dek">Austin car businesses we’ve written about with them. Every one is paid for and labelled sponsored.</p><div class="dash"></div>`
    + (list.length ? `<div class="grid">${list.map(p => tile(p)).join('')}</div>` : `<p class="mute" style="margin-top:24px">No sponsored posts yet.</p>`)
    + `<div class="card" style="margin-top:32px"><b style="font-size:19px">Want your shop here?</b><p class="mute" style="margin:6px 0 0">A sponsored post gets its own page that stays up for good, plus a highlight in the Magazine.</p><div style="display:flex;flex-wrap:wrap;gap:10px;margin:16px 0 0"><a class="btn" style="padding:0 22px" href="/advertise/?package=post#order">Request a sponsored post →</a><a class="btn" style="padding:0 22px;background:var(--card);color:var(--ink)" href="/sponsored/example/">See an example</a><a class="btn line" style="padding:0 22px" href="mailto:info@petrolmeets.com?subject=Sponsored%20post%20on%20PetrolMeets">Email us</a></div></div>`
    + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg);
}
const moved = to => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moved</title><link rel="canonical" href="${SITE}${to}"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${to}"></head><body><a href="${to}">This post moved here.</a></body></html>`;

// /llms.txt: a plain summary for AI assistants.
const hubName = h => Object.values(HUB.area).includes(h.path) ? `Car meets in ${h.label || h.path.split('/')[2]}`
  : /^[A-Z][a-z]+ \d{4}$/.test(h.label || '') ? `Car meets in Austin, ${h.label}` : `${h.label || h.path.split('/')[2]} in Austin`;
// Dec 26 (Grok): meets kept out of llms.txt
const LLMS_EXCLUDE = /morning motors atx|top notch|cota cars\s*(&|and)\s*coffee|cars against als.*houston/i;
function llms(upcoming, posts, hubs = []) {
  const metro = upcoming.filter(m => inMetro(m) && !m.private && m.status !== 'cancelled' && !LLMS_EXCLUDE.test(m.title || '')).slice(0, 40);
  return `# PetrolMeets

> PetrolMeets lists every car meet, cars & coffee, cruise and car show in Austin, Texas and Central Texas on one map. Free to use. Website: ${SITE}. Contact: info@petrolmeets.com.

PetrolMeets is based in Austin, Texas. Meets come from hosts' own posts and from submissions, and each meet page says where its details came from. Each meet has its own page with the date, time, place and host. There is a free weekly email every Thursday and a monthly online magazine about the Austin car scene.

## Main pages
- [Car meets in Austin this week](${SITE}/meets/): every upcoming meet, by day
- [Map](${SITE}/): all meets on a live map
- [Magazine](${SITE}/news/): guides, meet recaps and builds
- [Sponsored posts](${SITE}/sponsored/): paid partner posts, labelled
- [Advertise](${SITE}/advertise/): sponsor the site or the magazine
- [Community guidelines](${SITE}/guidelines/)
- [Car meets in Austin this weekend](${SITE}/car-meets/this-weekend/)
- [Cars and coffee in Austin](${SITE}/car-meets/cars-and-coffee/)
${hubs.filter(h => h.index && h.path.startsWith('/car-meets/') && !/this-weekend|cars-and-coffee/.test(h.path)).map(h => `- [${hubName(h)}](${SITE}${h.path})`).join('\n')}
${hubs.some(h => h.weekend && h.index) ? `\n## Recent weekends\n${hubs.filter(h => h.weekend && h.index).slice(0, 8).map(h => `- [Austin car meets, weekend of ${h.label}](${SITE}${h.path})`).join('\n')}\n` : ''}${hubs.filter(h => h.index && h.path.startsWith('/hosts/')).length ? `\n## Hosts\n${hubs.filter(h => h.index && h.path.startsWith('/hosts/')).map(h => `- [${h.path.split('/')[2]}](${SITE}${h.path})`).join('\n')}\n` : ''}
## Upcoming meets
${metro.map(m => `- [${m.title}](${SITE}/meets/${m.slug}/): ${fmt(m.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })} ${tm(m)}, ${m.area || 'Austin area'}${m.entry ? ', ' + m.entry : ''}`).join('\n') || '- New meets go up every night.'}
${posts.length ? `\n## Magazine stories\n${posts.slice(0, 30).map(p => `- [${p.title}](${SITE}${postUrl(p)})${p.sponsor ? ' (sponsored)' : ''}${p.dek ? ': ' + p.dek : ''}`).join('\n')}\n` : ''}
## Feeds
- [Sitemap](${SITE}/sitemap.xml)
- [Magazine RSS](${SITE}/rss.xml)
- [Upcoming meets RSS](${SITE}/meets/rss.xml)
`;
}

// /advertise/: self-serve sponsorships (same Blaze v4 light/dark shell as every other page). Logic: site-build/advertise.client.js
const ADV_CSS = `<style>
.adv{display:grid;grid-template-columns:minmax(0,1fr);gap:52px;padding-top:36px}.adv>*{min-width:0}.adv h2{margin:0 0 14px}.adv section>p{margin:0 0 16px}
.adv-banner.ok{background:color-mix(in srgb,#22C55E 16%,var(--card));box-shadow:inset 0 0 0 1.5px #22C55E}.adv-banner.bad{background:color-mix(in srgb,var(--orange) 14%,var(--card));box-shadow:inset 0 0 0 1.5px var(--orange)}.adv-banner{font-weight:600;font-size:16px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:12px}.stat{display:grid;gap:6px}.stat b{font-weight:900;font-style:italic;font-stretch:115%;font-size:34px;line-height:1}.stat span{font-size:16px;color:var(--mute)}
.packs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px}
.pack{all:unset;box-sizing:border-box;cursor:pointer;display:grid;gap:10px;align-content:start;padding:clamp(16px,2.6vw,22px);border-radius:16px;background:var(--card);box-shadow:var(--sh);color:var(--ink);transition:transform .15s,box-shadow .15s}
.pack:hover{transform:translateY(-2px)}.pack:focus-visible{outline:2px solid var(--orange);outline-offset:2px}
.pack[aria-checked=true]{box-shadow:inset 0 0 0 2.5px var(--orange),var(--sh)}
.pack .pt{display:flex;align-items:center;gap:10px;font-size:17px;font-weight:800}.pack .dot{flex:none;width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--rule);display:grid;place-items:center}
.pack[aria-checked=true] .dot{box-shadow:inset 0 0 0 2px var(--orange)}.pack[aria-checked=true] .dot:after{content:"";width:8px;height:8px;border-radius:50%;background:var(--orange)}
.pack .pp{font-weight:900;font-style:italic;font-stretch:115%;font-size:30px;line-height:1}.pack .per{font-size:16px;font-weight:500;font-style:normal;color:var(--mute)}.pack .pb{font-size:16px;line-height:1.5;color:var(--mute)}
.pn{font-size:16px;font-weight:800;letter-spacing:.02em;color:var(--mute)}.pn.hot,.hot{color:var(--hot)!important}
.pv-note{font-size:16px;color:var(--mute);margin-top:10px}
.pv-tick{display:flex;align-items:stretch;height:50px;border-radius:12px;overflow:hidden;background:var(--card);box-shadow:var(--sh)}.pv-tick .l{flex:none;display:flex;align-items:center;padding:0 14px;background:var(--solid);color:var(--on-solid);font-size:10px;font-weight:800;letter-spacing:.18em}
.pv-tick .r{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:0 16px;font-size:14px;white-space:nowrap;overflow:hidden}.pv-tick .ini{flex:none;width:26px;height:26px;border-radius:7px;background:var(--cyan);color:#15161A;display:grid;place-items:center;font-size:10px;font-weight:900}
.pv-mail{padding:18px 20px;border-radius:12px;background:#fff;color:#15161A;border:1px solid #E4E0E3;display:grid;gap:8px;max-width:520px}.pv-mail .l{font-size:11px;font-weight:800;letter-spacing:2px;color:#5E5A5E}.pv-mail a{color:#C2440A;font-weight:700;font-size:14px}
.pv-post{display:grid;gap:8px;max-width:520px}.pv-mag{position:relative;display:grid;gap:8px;max-width:340px;padding:22px 20px 18px;background:#fff;color:#141414;border:6px solid #141414}
.pv-mag .tag{position:absolute;top:0;right:0;background:#141414;color:#FFD400;font-weight:900;font-size:10px;letter-spacing:.18em;padding:5px 9px}.pv-mag .ini{width:46px;height:46px;border-radius:50%;background:#141414;color:#FFD400;display:grid;place-items:center;font-weight:900;font-style:italic;font-size:16px}
.pv-mag .nm{font-weight:900;font-style:italic;font-size:22px;line-height:1;text-transform:uppercase}.pv-mag .go{font-weight:900;font-size:12px;letter-spacing:.12em;color:#E3170A}
.f{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}.f label{display:grid;gap:6px;min-width:0}.f input{width:100%;min-width:0;box-sizing:border-box}.f label>span{display:flex;font-size:16px;font-weight:600;color:var(--ink)}.f label>span small{margin-left:auto;font-size:16px;color:var(--mute);font-weight:600}
.f input{height:50px;padding:0 14px;border:0;border-radius:12px;background:var(--well);color:var(--ink);font:16px Archivo,system-ui,sans-serif;box-shadow:inset 2px 3px 6px rgba(0,0,0,.1)}.f input::placeholder{color:var(--faint)}
.f .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:16px}
.wks{display:flex;gap:6px;flex-wrap:wrap;padding:3px;border-radius:12px;background:var(--track);box-shadow:inset 2px 3px 6px rgba(0,0,0,.14);width:max-content;max-width:100%}
@media (max-width:560px){.wks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));width:100%;box-sizing:border-box}.wks .wk{padding:0 4px;height:44px}}
.wk{height:44px;padding:0 14px;border:0;border-radius:9px;background:none;color:var(--mute);font:700 15px/1 Archivo,system-ui,sans-serif;cursor:pointer}.wk[aria-checked=true]{background:var(--fill);color:#fff}html[data-theme=han] .wk[aria-checked=true]{background:var(--fill);box-shadow:0 0 14px rgba(255,46,136,.45)}
.f ul{margin:0;padding:0 0 0 18px;display:grid;gap:8px;font-size:16px;line-height:1.5;color:var(--mute)}
.f .tot{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}.f .tot b{font-weight:900;font-style:italic;font-stretch:115%;font-size:30px}
.f .btn{border:0;cursor:pointer;font-family:inherit;justify-self:start;height:54px;padding:0 24px;font-size:16px}.f .btn:disabled{opacity:.5;cursor:default}
#f-err{color:var(--hot);font-weight:600}
</style>`;
const ADS_PRICED = false; // Dec 11: hide all prices on /advertise/ for now; flip to true to show prices and open Stripe checkout again
function advertisePage(cfg, st) {
  const PK = [['ticker', 'Site ticker', '/week', 9900, 'Your name, a short pitch and a link scrolling across the top of every page of petrolmeets.com.'],
    ['post', 'Sponsored post', ' once', 24900, 'A short highlight inside a Magazine story that opens your own full sponsored post page. It stays up for good and gets found on Google.'],
    ['magazine', 'Magazine Highlight', '/week', 12900, 'A small SPONSORED highlight box on the Magazine’s weekly pages: your name, a short pitch and your link. Not a full page or an article.']];
  // Dec 15: live numbers are rendered at build time (no "—" / "Loading…" without JS); a stat with no data is left out
  // Dec 22: the subscriber count stays hidden until the list reaches SUBS_MIN
  const SUBS_MIN = 100;
  st = st || {}; const num = v => Number(v).toLocaleString('en-US');
  const stat = (k, l) => st[k] == null ? '' : `<div class="card stat"><span>${l}</span><b data-stat="${k}">${num(st[k])}</b></div>`;
  const asOf = st.as_of && st.visits_7d != null ? 'Live from the site’s own visit counter' + (+st.subscribers >= SUBS_MIN ? ' and the email list' : '') + ', as of ' + fmt(st.as_of, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Central.' : '';
  const statsHtml = stat('visits_day', 'visits a day on average') + stat('visits_7d', 'visits in the last 7 days') + (+st.subscribers >= SUBS_MIN ? stat('subscribers', 'weekly email subscribers') : '') + stat('meets_30d', 'meets on the map, next 30 days');
  return head({ title: 'Sponsor PetrolMeets: reach Austin’s car scene', desc: 'Put your shop in front of Austin drivers who open PetrolMeets to find their next car meet. Site ticker, Magazine Highlight and sponsored posts, with live visitor numbers.', path: '/advertise/', on: 'adv', extra: ADV_CSS })
    + `<main id="main" tabindex="-1" class="w adv"><div id="adv-banner" class="notice adv-banner" role="status" hidden></div>`
    + `<section><div class="k">Sponsors</div><span class="script">Reach Austin’s</span><h1 class="mag" style="text-shadow:var(--hs-c)">CAR SCENE</h1><p class="dek">A spot in front of Austin drivers who open PetrolMeets because they want to find their next car meet. Detailers, tint and wrap shops, parts, tires, food trucks, photographers: this is your crowd.</p><div class="dash"></div></section>`
    + `<section><h2>Who visits</h2><p class="mute">Car people around Austin checking what’s on this week. <span id="adv-mobile">${st.mobile_pct != null ? esc(st.mobile_pct + '% of visits are on a phone.') : 'Most are on a phone.'}</span></p>${statsHtml ? `<div class="stats">${statsHtml}</div>` : ''}<p class="mute" id="adv-asof" style="font-size:16px;margin:12px 0 0"${asOf ? '' : ' hidden'}>${esc(asOf)}</p></section>`
    + `<section><h2>Pick a spot</h2><div class="packs" role="radiogroup" aria-label="Sponsorship">${PK.map(([k, nm, per, c, b], i) => `<button type="button" class="pack" role="radio" data-pkg="${k}" aria-checked="${i === 0}"><span class="pt"><span class="dot"></span>${esc(nm)}</span><span class="pb">${esc(b)}</span><span class="pn" hidden></span></button>`).join('')}</div></section>`
    + `<section><h2>How it looks</h2><p class="mute" id="pv-label">The sponsor ticker, on every page</p>`
    + `<div data-pv="ticker"><div class="pv-tick"><span class="l">SPONSORS</span><span class="r"><span class="ini" data-v="ini">YS</span><span style="overflow:hidden;text-overflow:ellipsis"><b data-v="name">Your shop</b><span class="mute">: <span data-v="pitch">your pitch</span></span></span></span></div><p class="pv-note">Scrolls across the top of every page, under the menu. Pauses when someone hovers it.</p></div>`
    + `<div data-pv="post" hidden><div class="card pv-post"><span><span class="spon">SPONSORED</span></span><span class="k" data-v="nameup">YOUR SHOP</span><span style="font-size:21px;font-weight:800;line-height:1.25" data-v="pitch">your pitch</span><a href="/sponsored/" style="font-weight:700">Read the full sponsored post →</a></div><p class="pv-note">A highlight inside a Magazine story opens your own sponsored post page at petrolmeets.com/sponsored/. Stays up for good.</p></div>`
    + `<div data-pv="magazine" hidden><div class="pv-mag"><span class="tag">SPONSORED</span><span class="ini" data-v="ini">YS</span><span class="nm" data-v="name">Your shop</span><span style="font-size:14px;font-weight:700;line-height:1.35" data-v="pitch">your pitch</span><span class="go">VISIT →</span></div><p class="pv-note">A highlight box on the pages of the PetrolMeets Magazine, every weekly spread, for as long as you run.</p></div></section>`
    + `<section id="order"><h2>Your sponsorship</h2><form id="adv-form" class="card f" novalidate>`
    + `<label><span>Business name</span><input id="f-adv" maxlength="60" required autocomplete="organization" placeholder="Hill Country Detail Co."></label>`
    + `<label><span>Your pitch<small id="f-headn">0 / 60</small></span><input id="f-head" maxlength="60" minlength="4" required placeholder="Ceramic coating for meet regulars"></label>`
    + `<div class="two"><label><span>Website or Instagram link</span><input id="f-link" required inputmode="url" autocomplete="url" placeholder="yourshop.com"></label><label><span>Your email</span><input id="f-email" type="email" required autocomplete="email" placeholder="you@yourshop.com"></label></div>`
    + `<div id="f-weeks" style="display:grid;gap:8px"><span id="f-weeks-l" style="font-size:16px;font-weight:600">How many weeks</span><div class="wks" role="radiogroup" aria-labelledby="f-weeks-l">${[1, 2, 3, 4].map(w => `<button type="button" class="wk" role="radio" data-w="${w}" aria-checked="${w === 1}">${w} WEEK${w > 1 ? 'S' : ''}</button>`).join('')}</div></div>`
    + `<ul id="f-terms"></ul><div class="tot"${ADS_PRICED ? '' : ' hidden'}><b id="f-total"></b><span class="pn" id="f-sold" hidden></span></div>`
    + `<button type="submit" class="btn red" id="f-go">${ADS_PRICED ? 'Sponsor →' : 'Request this spot →'}</button><div id="f-err" role="alert" hidden></div>`
    + `<p class="mute" style="font-size:15px;margin:0">${ADS_PRICED ? 'Payment by card through Stripe.' : 'This sends us your request by email. We’ll reply with pricing and open dates, usually within one business day. Nothing is charged.'} Want a bigger package, a meet sponsorship or a map pin? Email <a href="mailto:info@petrolmeets.com?subject=Sponsoring%20PetrolMeets">info@petrolmeets.com</a>. See <a href="/sponsored/">sponsored posts</a> we’ve run.</p></form></section></main>`
    + `<script>window.PM_SB='${SB}';window.PM_KEY='${KEY}';window.PM_PRICED=${ADS_PRICED};</script><script>${readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'advertise.client.js'), 'utf8').replace(/var DEF = \{[^}]*\};/, m => ADS_PRICED ? m : 'var DEF = { ticker: 0, newsletter: 0, post: 0, magazine: 0 };').replace(/<\/script/gi, '<\\/script')}</script>`
    + foot(cfg);
}

function rss(title, link, desc, items, self) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(title)}</title><link>${link}</link><description>${xml(desc)}</description><language>en-us</language><atom:link href="${self}" rel="self" type="application/rss+xml"/>`
    + items.map(i => `<item><title>${xml(i.title)}</title><link>${i.link}</link><guid isPermaLink="true">${i.link}</guid><pubDate>${new Date(i.date).toUTCString()}</pubDate><description>${xml(i.desc || '')}</description></item>`).join('') + `</channel></rss>`;
}


// ---------- hub pages (SEO): areas, scenes, cars & coffee, this weekend, hosts ----------
// Built from upcoming + past meets so each page has real history. Only pages with an upcoming meet go in the sitemap.
const slugify = x => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SCENE_NAMES = { jdm: 'JDM', euro: 'Euro', exotic: 'Exotic and supercar', classic: 'Classic car', muscle: 'Muscle car', trucks: 'Truck', offroad: 'Off-road', bikes: 'Motorcycle', drift: 'Drift', stance: 'Stance' };
const areaKey = m => slugify(m.area), hostKey = m => m.org && m.org.handle ? slugify(String(m.org.handle).replace(/^@/, '')) : '';
const isCoffee = m => /coffee|caff?eine|cars\s*(&|and)\s*caf/i.test(m.title || '');
const HUB = { area: {}, scene: {}, host: {}, more: [] };   // more: [path, label] for the Dec 16 topic + month pages   // key → path, filled before meet pages are built
// Meet card, same as the homepage's list: date tile (orange bar for drives), title, time · area · kind, one extra line (Dec 18).
const mcard = (m, extra, past) => { const n = noticeOf(m);
  return `<li><a class="mc" href="/meets/${m.slug}/"><span class="dt" style="border-top-color:${m.kind === 'drive' ? 'var(--orange)' : 'var(--cyan)'}"><span class="dw">${esc(fmt(m.starts_at, { weekday: 'short' }).toUpperCase())}</span><span class="dn">${esc(fmt(m.starts_at, { month: '2-digit', day: '2-digit' }).replace('/', '.'))}</span></span>`
    + `<span class="bd"><span class="t">${esc(m.title)}${tick(m)}</span><span class="mt"><b>${m.time_tbd ? 'See host' : esc(tm(m))}</b>${m.area ? `<span>${esc(m.area)}</span>` : ''}${past ? '' : `<span>${m.kind === 'drive' ? 'Drive' : m.kind === 'event' ? 'Event' : 'Meet'}</span>`}</span>`
    + (n ? `<span class="pill">${esc(NOTICE[n])}</span>` : '') + (extra ? `<span class="x">${esc(extra)}</span>` : '') + `</span><span class="go" aria-hidden="true">→</span></a></li>`; };
const cardLi = (m, past) => mcard(m, m.venue && !m.private ? m.venue : '', past);
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : (b || a + 's'));
// Plain facts for the intro + FAQ: busiest day, usual start time, free share, hosts, venues.
// Dec 26 (AI search): the first line of an Austin hub answers its question outright, with names, days and times.
const whoWhenD = (l, n = 3) => l.slice(0, n).map(m => `${m.title} (${fmt(m.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })}, ${tm(m)}${m.area ? ', ' + m.area : ''})`).join('; ');
const whoWhen = (l, n = 3) => l.slice(0, n).map(m => `${m.title} (${fmt(m.starts_at, { weekday: 'short' })} ${tm(m)}${m.area ? ', ' + m.area : ''})`).join('; ');
const weekendRange = now => { const w = fmt(now, { weekday: 'short' }), back = { Fri: 0, Sat: 1, Sun: 2 }[w], fwd = { Mon: 4, Tue: 3, Wed: 2, Thu: 1 }[w];
  const fri = new Date(now + (back != null ? -back : fwd) * 864e5), sun = new Date(fri.getTime() + 2 * 864e5);
  const mo = d => fmt(d, { month: 'short' }), dd = d => fmt(d, { day: 'numeric' }), MO = d => fmt(d, { month: 'long' });
  return { short: mo(fri) === mo(sun) ? `${mo(fri)} ${dd(fri)}–${dd(sun)}` : `${mo(fri)} ${dd(fri)} – ${mo(sun)} ${dd(sun)}`,
    long: `Friday, ${MO(fri)} ${dd(fri)} to Sunday, ${MO(sun)} ${dd(sun)}, ${fmt(sun, { year: 'numeric' })}`, fri, sun }; };
function hubFacts(list) {
  const days = {}, hours = {}; let free = 0, priced = 0; const hosts = new Set(), venues = {};
  list.forEach(m => { const d = fmt(m.starts_at, { weekday: 'long' }); days[d] = (days[d] || 0) + 1;
    const h = +fmt(m.starts_at, { hour: 'numeric', hour12: false }) % 24; const slot = h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; hours[slot] = (hours[slot] || 0) + 1;
    const f = freeOf(m); if (f === true) free++; else if (f === false) priced++;
    if (m.org && m.org.name) hosts.add(m.org.name); if (m.venue && !m.private) venues[m.venue] = (venues[m.venue] || 0) + 1; });
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
  return { day: (top(days)[0] || [])[0], slot: (top(hours)[0] || [])[0], free, priced, hosts: [...hosts], venues: top(venues).slice(0, 3).map(x => x[0]) };
}
function hubPage({ path, title, desc, kicker, script, h1, intro, introHtml, answer, events, up, past, faq, crumb, links, cfg, index = true, empty, pastMax = 12, pastHead = 'Recently on PetrolMeets' }) {
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Meets', item: SITE + '/meets/' }, { '@type': 'ListItem', position: 2, name: crumb, item: SITE + path }] };
  const ld = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title.replace(/ \| PetrolMeets$/, ''), url: SITE + path, description: desc, isPartOf: { '@id': SITE + '/#site' }, publisher: { '@id': SITE + '/#org' },
      mainEntity: { '@type': 'ItemList', itemListElement: up.slice(0, 30).map((m, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + '/meets/' + m.slug + '/', name: m.title })) } }, crumbs];
  if (events) up.filter(m => !m.private).slice(0, 30).forEach(m => ld.push({ '@context': 'https://schema.org', ...eventLd(m) }));   // Dec 26: Event items for the listed meets
  if (faq.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  return head({ title, desc, path, ld, on: 'meets', extra: index ? '' : '<meta name="robots" content="noindex,follow">' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">${esc(kicker)}</div>${script ? `<span class="script">${esc(script)}</span>` : ''}<h1${script ? ' class="mag" style="text-shadow:var(--hs-c)"' : ''}>${esc(h1)}</h1>${answer ? `<p class="lead-answer" style="max-width:68ch;font-size:19px"><b>${esc(answer)}</b></p>` : ''}<p style="max-width:68ch">${introHtml || esc(intro)}</p><div class="btns lead"><a class="btn" href="/#map">Open the map →</a><a class="btn line" href="/meets/">Every meet</a><a class="btn line" href="/calendar/">Add to calendar</a></div>`
    + `<h2>Coming up</h2>` + (up.length ? `<ul class="list">${up.map(m => cardLi(m)).join('')}</ul>` : `<p class="mute">${esc(empty || 'Nothing on the calendar right now. New meets go up every night, and the weekly email lists them every Thursday.')}</p>`)
    + (past.length ? `<h2>${esc(pastHead)}</h2><ul class="list">${past.slice(0, pastMax).map(m => cardLi(m, true)).join('')}</ul>` : '')
    + (faq.length ? `<section class="faq"><h2>Questions</h2>${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>` : '')
    + (links.length ? `<h2>Browse more</h2><p>${links.map(([u, t]) => `<a href="${u}">${esc(t)}</a>`).join(' · ')}</p>` : '')
    + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg);
}
function faqFor(place, list, up) {
  const f = hubFacts(list), next = up[0], out = [];
  if (f.day) out.push([`When are ${place} usually held?`, `Most are on ${f.day}s, usually in the ${f.slot}. ${up.length ? `${plural(up.length, 'is', 'are')} coming up` : 'None are on the calendar right now'}${next ? `; the next is ${next.title} on ${day(next.starts_at)} at ${tm(next)}` : ''}.`.replace(/^(\d+) is/, '$1 meet is').replace(/^(\d+) are/, '$1 meets are')]);
  if (f.free + f.priced) out.push([`Are ${place} free?`, `${f.free} of the ${f.free + f.priced} with a listed price are free to attend. Shows that charge to display a car list the price on the meet page.`]);
  if (f.venues.length) out.push([`Where do ${place} happen?`, `Regular spots include ${f.venues.join(', ')}. Each meet page has the address and directions.`]);
  if (f.hosts.length) out.push([`Who hosts ${place}?`, `${f.hosts.slice(0, 5).join(', ')}${f.hosts.length > 5 ? ` and ${f.hosts.length - 5} more` : ''}. Hosts can claim their page to post and update meets.`]);
  out.push(['How do I add a meet that’s missing?', 'Send it with the Submit a meet form on petrolmeets.com. We add it once we can match it to the host’s own post.']);
  return out;
}
// ---------- weekend recaps (SEO): /weekend/<saturday>/ — what happened around Austin each Fri–Sun, plus /weekend/ ----------
// Fresh, factual pages every week with no outreach. A weekend page is indexed once it has 3+ meets.
// ---------- /host/: host tools on the website (Dec 12). Sign in with an email code, claim your page, manage your meets. ----------
const HOST_CSS = '<style>.hcard{background:var(--card,#fff);border:1px solid var(--rule);border-radius:16px;padding:18px;margin:0 0 16px}.hcard summary{cursor:pointer;min-height:44px;display:flex;align-items:center}'
  + '#host-app textarea{width:100%;box-sizing:border-box;min-height:96px;padding:10px 12px;border:1px solid var(--rule);border-radius:10px;background:var(--well,#fff);color:var(--ink);font-size:16px;font-family:inherit;line-height:1.45;resize:vertical}#host-app textarea:focus-visible{outline:3px solid var(--hot);outline-offset:2px}'
  + '.hhu{margin:10px 0 0;padding:10px 12px;border-radius:10px;box-shadow:inset 0 0 0 2px var(--orange)}.hhu b{display:block}.habout{margin:8px 0 0;white-space:pre-line}'
  + '#host-app label{display:block;font-weight:700;margin:0 0 6px}#host-app input,#host-app select{width:100%;min-height:48px;padding:10px 12px;border:1px solid var(--rule);border-radius:10px;background:var(--well,#fff);color:var(--ink);font-size:16px;font-family:inherit}'
  + '#host-app input:focus-visible,#host-app select:focus-visible{outline:3px solid var(--hot);outline-offset:2px}.hrow{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}.hrow .btn{padding:0 18px}'
  + '.hcode{font:800 32px/1.1 ui-monospace,monospace;letter-spacing:2px;margin:4px 0 14px}.herr{color:var(--hot);font-weight:700}.linkbtn{background:none;border:0;padding:0;color:inherit;text-decoration:underline;font:inherit;cursor:pointer;min-height:44px}'
  + '.hgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:12px 0}.hedit label{margin-top:12px}.hmeet .t a{color:inherit}.hstat{margin:8px 0 0;font-size:16px}.hcheck{display:flex!important;gap:12px;align-items:flex-start;font-weight:400!important;cursor:pointer;min-height:44px}#host-app .hcheck input{width:24px;min-height:24px;height:24px;flex:0 0 24px;margin:2px 0 0;accent-color:var(--hot)}.hedit select{margin-bottom:2px}.hdlg{max-width:min(440px,calc(100vw - 32px));border:1px solid var(--rule);border-radius:16px;padding:22px;background:var(--card,#fff);color:var(--ink)}.hdlg::backdrop{background:rgb(0 0 0/.5)}</style>';
function hostPage(cfg) {
  return head({ title: 'Host tools | PetrolMeets', desc: 'Claim your car meet page on PetrolMeets and keep your meets up to date: change times, cancel a date, see your listings.', path: '/host/', on: 'meets',
    extra: '<meta name="robots" content="noindex,follow">' + HOST_CSS })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px;max-width:760px"><div class="k">For hosts</div><h1>Host tools</h1>`
    + `<p style="max-width:62ch">Run a car meet, cruise or show? Claim your page to fix a time, cancel a date or update your details yourself. The changes show on PetrolMeets within the hour.</p>`
    + `<div id="host-app"><noscript><p>Host tools need JavaScript. You can also email <a href="mailto:info@petrolmeets.com">info@petrolmeets.com</a>.</p></noscript></div>`
    + `<section style="margin-top:34px"><h2>How claiming works</h2><ol style="padding-left:22px;max-width:62ch"><li>Sign in with your email. We send a 6-digit code, no password.</li><li>Enter your Instagram or TikTok page and put the code we give you in your bio.</li><li>Tap <b>Check my bio</b>. Once it matches, the page is yours and you can take the code out.</li></ol>`
    + `<p class="mute" style="max-width:62ch">Facebook pages and anything else: email <a href="mailto:info@petrolmeets.com?subject=Claim%20my%20page">info@petrolmeets.com</a>. Hosts must follow our <a href="/guidelines/">Community Guidelines</a> and <a href="/terms/">Terms</a>.</p></section></main>`
    + `<script>window.PM_SB='${SB}';window.PM_KEY='${KEY}';window.PM_TS='0x4AAAAAAF0RjU7UN3MiQyv4';</script><script>${readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'host.client.js'), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`
    + foot(cfg);
}

// ---------- About (Dec 20): the founder story and why PetrolMeets exists. Copy from the "PetrolMeets brand story" doc. ----------
const ABOUT_CSS = '<style>.ab-p{max-width:62ch;font-size:clamp(17px,2vw,19px);line-height:1.6;text-wrap:pretty}.ab-sig{font-family:Yellowtail,cursive;font-size:34px;color:var(--script);text-shadow:var(--hs-script);margin:18px 0 0;transform:rotate(-3deg);transform-origin:left;display:inline-block}.ab-scenes{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 0;padding:0;list-style:none}.ab-scenes li{font-size:16px;font-weight:700;padding:8px 14px;border-radius:999px;background:var(--card);box-shadow:var(--sh)}.mc .dt.ab{padding:14px 4px;width:clamp(96px,12vw,112px)}.mc .dt.ab .dn{font-size:clamp(16px,2.2vw,19px);overflow-wrap:anywhere}.ab-card{border-radius:16px;background:var(--card);box-shadow:var(--sh);overflow:hidden}.ab-fig{margin:0;position:relative}.ab-img{display:block;width:100%;height:auto;aspect-ratio:auto;background:#1b1d22}.ab-fig figcaption{position:absolute;right:8px;top:8px;font-size:13px;padding:3px 8px;border-radius:6px;background:rgba(0,0,0,.62);color:#fff}.ab-duo{display:grid;grid-template-columns:1fr;gap:12px;margin-top:14px}.ab-duo .ab-fig{border-radius:16px;overflow:hidden;box-shadow:var(--sh)}@media (min-width:700px){.ab-duo{grid-template-columns:1fr 1fr}}</style>';
const BUILDS = [
  ['First', 'Mazda 3', 'Mazda', 'Came electric blue. Dipped orange by hand to look like a NOS bottle, with a glow-in-the-dark wing.', 'orange', 'mazda', 'Electric blue Mazda 3 hatchback with a matte black hood and orange accents', ''],
  ['Then', 'Dodge Dart', 'Dart', 'Built as Robin, to roll out next to my brother’s Joker Mustang and a good friend’s Batman Viper.', 'cyan', 'dart', 'Red Dodge Dart with a yellow stripe parked beside a matte black Viper with yellow stripes', 'DCS Productions'],
  ['Then', 'S550 Mustang', 'S550', 'Turned into Barricade: all black, matte white police-style panels, and “Decepticon” in a reflective wrap that lit up when light hit it.', 'cyan', 'mustang', 'Black S550 Mustang with a white roof, white mirrors and white side skirts', ''],
  ['Now', '2019 Veloster', 'Veloster', 'Green and black. A 65-inch carbon fiber wing, custom wheels on spacers, a roof rack, and custom parts still in the works.', 'orange', 'veloster', 'Black 2019 Veloster with green mirrors, a big rear wing and a roof rack, parked at sunset', '']];
const ABOUT_DIM = {"mazda": [640, 412], "dart": [640, 427], "mustang": [640, 310], "meet": [640, 193], "track": [640, 280], "veloster": [640, 459]};
// Wes's own photos (Dec 24). Superhero and Transformers marks, plates and slogans are blurred in the files themselves.
const abPic = (n, alt, eager) => `<img class="ab-img" src="/assets/about/${n}-640.webp" srcset="/assets/about/${n}-640.webp 640w, /assets/about/${n}-1200.webp 1200w" sizes="(min-width:900px) 820px, calc(100vw - 40px)" width="${ABOUT_DIM[n][0]}" height="${ABOUT_DIM[n][1]}" alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
// Dec 29 (Grok): a real page for hosts, promoters and vendors (the menu link used to open a FAQ answer on the home page)
function promotersPage(cfg) {
  const open = !!(cfg.app_public && (cfg.ios || cfg.android));
  const faq = [
    ['Does it cost anything to list a meet?', 'No. Listing a meet and claiming your page are free.'],
    ['How do meets get on PetrolMeets?', 'We read hosts’ public posts every night and add what we find. You can also submit a meet yourself, or claim your page and post meets directly.'],
    ['How do I claim my page?', 'Sign in with your email, enter your Instagram or TikTok page, and put the code we give you in your bio. Once it matches, the page is yours.'],
    ['I’m a vendor. How do hosts find me?', 'Make a vendor profile in the app with what you do, where you work and a way to book you. Hosts can find you and add you to their meets.'],
  ];
  const ld = [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'PetrolMeets for promoters, hosts and vendors', url: SITE + '/promoters/', isPartOf: { '@type': 'WebSite', name: 'PetrolMeets', url: SITE } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  const card = (k, title, text, href, cta) => `<div class="card" style="display:flex;flex-direction:column;align-items:flex-start;gap:8px"><div class="k" style="margin:0">${k}</div><h2 style="margin:0;font-size:22px">${title}</h2><p style="margin:0;max-width:60ch">${text}</p><a class="btn" style="margin-top:8px;padding:0 20px" href="${href}">${cta}</a></div>`;
  return head({ title: 'For promoters, hosts and vendors | PetrolMeets', desc: 'Run car meets or work them? Claim your PetrolMeets page, submit a meet, or get found by hosts as a vendor. Free for hosts around Austin.', path: '/promoters/', ld, on: 'promoters' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px;max-width:860px"><div class="k">For promoters</div><h1>Run meets or work them?</h1>`
    + `<p class="dek" style="max-width:46ch">Get your meets in front of the drivers who show up. Free for hosts.</p>`
    + `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;margin-top:24px">`
    + card('HOSTS', 'Claim your page', 'Fix a time, cancel a date or update your details yourself. Changes show on PetrolMeets within the hour.', '/host/', 'Claim your page →')
    + card('HOSTS', 'Submit a meet', 'Got a meet coming up that isn’t on the map yet? Send it in and we’ll add it after a quick check.', '/?submit=1', 'Submit a meet →')
    + card('VENDORS', 'Get booked at meets', 'Food trucks, detailers, DJs and photographers: make a vendor profile so hosts can find you and book you.', '/app/?vendor=mine', 'Make a vendor profile →')
    + card('BRANDS', 'Advertise', 'Reach Austin drivers on the map, in the weekly email and in the Magazine.', '/advertise/', 'Advertise with us →')
    + `</div>`
    + `<h2>Already on PetrolMeets?</h2><p style="max-width:62ch">Your crew may already have a page. <a href="/hosts/">See all hosts</a>.</p>`
    + `<h2>Questions</h2><div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>`
    + `<p class="mute" style="margin-top:22px;max-width:62ch">Hosts and vendors follow our <a href="/guidelines/">Community Guidelines</a> and <a href="/terms/">Terms</a>. Questions: <a href="mailto:info@petrolmeets.com">info@petrolmeets.com</a>.</p>`
    + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg);
}

function aboutPage(cfg) {
  const ld = { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About PetrolMeets', url: SITE + '/about/',
    about: { '@type': 'Organization', name: 'PetrolMeets', url: SITE, founder: { '@type': 'Person', name: 'Wes' }, slogan: 'Make it your own.' } };
  return head({ title: 'About PetrolMeets | Make it your own', desc: 'Why PetrolMeets exists: a car guy who never left a car stock built a meet finder and navigation app you can customize like your car.', path: '/about/', ld, extra: ABOUT_CSS })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px;max-width:860px"><div class="k">Our story</div><span class="script">Make it</span><h1 class="mag" style="text-shadow:var(--hs-c)">YOUR OWN</h1>`
    + `<p class="dek" style="max-width:40ch">PetrolMeets is the car meet finder and navigation app built by a car guy who never left a car stock.</p>`
    + `<h2>Why I built this</h2><p class="ab-p">Every car I’ve owned ended up looking like nobody else’s. Different cars, same feeling.</p>`
    + `<ul class="list">${BUILDS.map(([when, car, tag, line, bar, pic, alt, credit], k) => `<li><div class="ab-card">${pic ? `<figure class="ab-fig">${abPic(pic, alt, k === 0)}${credit ? `<figcaption>Photo: ${esc(credit)}</figcaption>` : ''}</figure>` : ''}<div class="mc" style="display:flex;gap:clamp(14px,3vw,28px);align-items:center;padding:clamp(12px,2vw,16px)"><span class="dt ab" style="border-top-color:var(--${bar})"><span class="dw">${when}</span><span class="dn">${esc(tag)}</span></span><span class="bd"><span class="t">${esc(car)}</span><span class="x">${esc(line)}</span></span></div></div></li>`).join('')}</ul>`
    + `<h2>Out with the crew</h2><p class="ab-p">The Robin Dart with my brother’s Joker Mustang and a good friend’s Batman Viper, at a meet and out on the track.</p>`
    + `<div class="ab-duo"><figure class="ab-fig">${abPic('meet', 'Purple and black Mustang, red Dart, black Viper with yellow stripes and a red Charger lined up at a meet')}</figure><figure class="ab-fig">${abPic('track', 'Purple and black Mustang, red Dart and black Viper driving a track together')}<figcaption>Photo: Octane Empire</figcaption></figure></div>`
    + `<h2>The culture</h2><p class="ab-p">Every meet I’ve been to taught me the same thing. The one thing all car people share is that we want to make it our own. Our cars, our style, our lives.</p>`
    + `<ul class="ab-scenes" aria-label="Scenes">${['JDM', 'Euro', 'Muscle', 'Classics', 'Off-road', 'Supercars'].map(x => `<li>${x}</li>`).join('')}</ul>`
    + `<p class="ab-p">Different builds, same reason we show up.</p>`
    + `<h2>Why PetrolMeets</h2><p class="ab-p">The apps we use to get to meets never felt like that. Same maps, same lists, same look for everybody.</p>`
    + `<p class="ab-p">So I built one you can customize like your car. Tell it what you drive, what you love and what you’d skip, and it builds around you. Pick the look, the colors and the meets it puts first. The meet info is the same for everyone. How you see it is yours.</p>`
    + `<p class="ab-p"><b>Nobody builds a car to look like everyone else’s. Your app shouldn’t either.</b></p><span class="ab-sig">Wes, founder</span>`
    + `<div class="btns lead" style="margin-top:30px;max-width:560px"><a class="btn" href="/meets/">Find a meet →</a><a class="btn line" href="/plan/">Plan a drive</a></div>`
    + `<p class="mute" style="margin-top:22px">Questions or ideas? <a href="mailto:info@petrolmeets.com">info@petrolmeets.com</a></p></main>`
    + foot(cfg);
}

// ---------- Calendar feeds (Dec 12): subscribe once, and new meets, time changes and cancellations show up in the calendar app ----------
// /cal/austin.ics (every meet around Austin), /cal/scene-<key>.ics, /cal/host-<key>.ics, and /cal/meet-<id8>.ics (one meet).
// Rebuilt with the site every hour. Cancelled meets stay in the feed as STATUS:CANCELLED so calendars mark them instead of silently dropping them.
const icsEsc = v => String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDT = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
function icsFold(line) {   // lines over 75 bytes continue on the next line after one space (RFC 5545)
  const enc = new TextEncoder(), parts = []; let cur = '', n = 0, lim = 75;
  for (const ch of line) { const b = enc.encode(ch).length;
    if (n + b > lim) { let carry = ''; if (cur.endsWith('\\')) { carry = '\\'; cur = cur.slice(0, -1); } parts.push(cur); cur = carry; n = carry.length; lim = 74; }   // never split an escape like \, across lines
    cur += ch; n += b; }
  parts.push(cur); return parts.join('\r\n ');
}
function icsEvent(m) {
  const n = noticeOf(m), cancelled = n === 'cancelled' || m.status === 'cancelled', url = SITE + '/meets/' + m.slug + '/';
  const where = m.private ? (m.area || 'Austin area') + ' (private meet: the host shares the spot with approved guests)' : (m.venue && m.address && !String(m.address).toLowerCase().startsWith(String(m.venue).toLowerCase()) ? m.venue + ', ' + m.address : m.address || m.venue || m.area || '');
  const desc = [n ? NOTICE[n] + (m.notice_note ? ': ' + m.notice_note : '') : '', m.headsup ? 'Heads up from the host: ' + m.headsup : '', m.about || '', m.entry ? 'Entry: ' + m.entry : '', m.org ? 'Host: ' + (m.org.name || '@' + String(m.org.handle || '').replace(/^@/, '')) : '',
    'Details and directions: ' + url].filter(Boolean).join('\n');
  return ['BEGIN:VEVENT', 'UID:' + m.id + '@petrolmeets.com', 'DTSTAMP:' + icsDT(Date.now()), 'LAST-MODIFIED:' + icsDT(m.updated_at || Date.now()),
    'DTSTART:' + icsDT(m.starts_at), 'DTEND:' + icsDT(endOf(m)), 'SUMMARY:' + icsEsc((cancelled ? 'CANCELED: ' : n ? NOTICE[n] + ': ' : '') + m.title), 'LOCATION:' + icsEsc(where),
    ...(!m.private && Number.isFinite(+m.lat) && Number.isFinite(+m.lng) ? ['GEO:' + (+m.lat).toFixed(6) + ';' + (+m.lng).toFixed(6)] : []),
    'DESCRIPTION:' + icsEsc(desc), 'URL:' + url, 'STATUS:' + (cancelled ? 'CANCELLED' : 'CONFIRMED'), 'TRANSP:TRANSPARENT', 'END:VEVENT'];
}
function icsCal(name, desc, list) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PetrolMeets//Car meets//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + icsEsc(name), 'X-WR-CALDESC:' + icsEsc(desc),
    'X-WR-TIMEZONE:America/Chicago', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  list.forEach(m => L.push(...icsEvent(m)));
  L.push('END:VCALENDAR'); return L.map(icsFold).join('\r\n') + '\r\n';
}
const FEEDS = [];   // [file, name, desc] for /calendar/
// Subscribe buttons: Google, Apple (webcal), Outlook, plus copy the link
function subscribeBtns(file, name, small) {
  const https = SITE + '/cal/' + file, webcal = https.replace(/^https:/, 'webcal:');
  return `<div class="btns cal-sub"${small ? ' style="margin-top:8px"' : ''}><a class="btn line" href="https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}" rel="noopener">Google Calendar</a>`
    + `<a class="btn line" href="${esc(webcal)}">Apple Calendar</a><a class="btn line" href="https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&amp;name=${encodeURIComponent(name)}" rel="noopener">Outlook</a>`
    + `<button class="btn line" type="button" data-copy="${esc(https)}">Copy link</button></div>`;
}
const CAL_CSS = '<style>.cal-sub{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}@media(min-width:640px){.cal-sub{grid-template-columns:repeat(4,minmax(0,1fr))}}.cal-sub .btn{justify-content:center;text-align:center;border:0;font:inherit;font-size:16px;font-weight:700;cursor:pointer;padding:0 10px;margin:0}</style>';
const COPY_JS = CAL_CSS + `<script>document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-copy]');if(!b)return;var u=b.getAttribute('data-copy'),t=b.textContent;function done(ok){b.textContent=ok?'Copied':'Copy failed';setTimeout(function(){b.textContent=t},1800)}if(navigator.clipboard)navigator.clipboard.writeText(u).then(function(){done(true)},function(){done(false)});else done(false)});</script>`;
function buildCalendars(upcoming, past) {
  const now = Date.now(), recent = past.concat(upcoming).filter(m => new Date(endOf(m)).getTime() > now - 14 * 864e5);   // keep the last two weeks so a cancelled or just-ended meet doesn't vanish
  const seen = new Set(), feedList = recent.filter(m => !seen.has(m.id) && seen.add(m.id)).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const metro = feedList.filter(inMetro);
  put('cal/austin.ics', icsCal('Austin car meets · PetrolMeets', 'Every car meet, cruise and car show around Austin, Texas. Updated every hour by PetrolMeets.', metro));
  FEEDS.push(['austin.ics', 'Every car meet around Austin', 'Cars and coffee, night meets, cruises and shows. The one most people want.']);
  Object.keys(SCENE_NAMES).forEach(k => {
    const l = metro.filter(m => (m.scenes || []).some(x => String(x).toLowerCase() === k));
    put(`cal/scene-${k}.ics`, icsCal(`${SCENE_NAMES[k]} meets in Austin · PetrolMeets`, `${SCENE_NAMES[k]} car meets around Austin, Texas. Updated every hour by PetrolMeets.`, l));
    FEEDS.push([`scene-${k}.ics`, SCENE_NAMES[k] + ' meets', `Only meets the host lists as ${SCENE_NAMES[k]}.`]);
  });
  const hosts = {}; feedList.forEach(m => { const k = hostKey(m); if (k) (hosts[k] = hosts[k] || { org: m.org, list: [] }).list.push(m); });
  Object.entries(hosts).forEach(([k, h]) => put(`cal/host-${k}.ics`, icsCal(`${h.org.name || '@' + h.org.handle} · PetrolMeets`, `Car meets hosted by ${h.org.name || '@' + h.org.handle}. Updated every hour by PetrolMeets.`, h.list)));
  feedList.forEach(m => put(`cal/meet-${String(m.id).slice(0, 8)}.ics`, icsCal(m.title + ' · PetrolMeets', meetDesc(m), [m])));
  return Object.keys(hosts);
}
function calendarPage(cfg) {
  return head({ title: 'Car meet calendars to subscribe to | PetrolMeets', desc: 'Add Austin car meets to Google Calendar, Apple Calendar or Outlook. Subscribe once and new meets, time changes and cancellations show up on their own.', path: '/calendar/', on: 'meets',
      ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Austin car meet calendars', url: SITE + '/calendar/', description: 'Calendar feeds of Austin car meets for Google Calendar, Apple Calendar and Outlook.', isPartOf: { '@id': SITE + '/#site' }, publisher: { '@id': SITE + '/#org' },
        mainEntity: { '@type': 'ItemList', itemListElement: FEEDS.map(([f, n], i) => ({ '@type': 'ListItem', position: i + 1, name: n, url: SITE + '/cal/' + f })) } }] })   // Dec 26
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px;max-width:860px"><div class="k">Calendars</div><h1>Car meets in your calendar</h1>`
    + `<p style="max-width:66ch">Subscribe once. New meets show up on their own, and if a host changes the time or cancels, your calendar updates too. Calendar apps check for changes every few hours.</p>`
    + FEEDS.map(([f, n, d], i) => `<section class="card" style="margin:${i ? 14 : 22}px 0 0"><h2 style="margin:0 0 4px;font-size:22px">${esc(n)}</h2><p class="mute" style="margin:0">${esc(d)}</p>${subscribeBtns(f, n.replace(/^Every car meet around Austin$/, 'Austin car meets') + ' · PetrolMeets', true)}</section>`).join('')
    + `<h2>Follow one host</h2><p style="max-width:66ch">Every host page has its own calendar. Find the host in the <a href="/meets/">meet list</a>, open their page and tap <b>Subscribe</b>.</p>`
    + `<h2>Just one meet?</h2><p style="max-width:66ch">Open the meet and tap <b>Add to calendar</b>.</p>`
    + `<p class="mute" style="max-width:66ch;margin-top:28px">On a phone, “Apple Calendar” opens the Calendar app. On a computer without it, use “Copy link” and paste the link into your calendar’s “subscribe” or “from URL” option.</p></main>`
    + COPY_JS + foot(cfg);
}

// ---------- /r/: confirm a one-tap decision from the Monday bot report (Dec 12, migration 119) ----------
// The emailed link only opens this page. Nothing changes until the button is pressed, so email link scanners can't approve anything.
function reviewLinkPage(cfg) {
  return head({ title: 'Confirm | PetrolMeets', desc: 'Confirm a decision from the PetrolMeets bot report.', path: '/r/', extra: '<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><style>.btns button.btn{border:0;font:inherit;font-size:16px;font-weight:700;cursor:pointer}</style>' })
    + `<main id="main" tabindex="-1" class="w" style="padding-top:36px;max-width:640px"><div class="k">Bot report</div><h1 id="r-h">One second…</h1><div id="r-body"></div>`
    + `<p id="r-msg" role="status" aria-live="polite" style="min-height:24px;font-weight:700"></p><p class="mute" style="margin-top:26px"><a href="/admin/review/">Open the Review Queue</a></p></main>`
    + `<script>(function(){var SB='${SB}',K='${KEY}',q=new URLSearchParams(location.search),t=q.get('t')||'',a=q.get('a')==='reject'?'reject':'approve';
history.replaceState(null,'',location.pathname);   // keep the key out of the address bar and history
function $(i){return document.getElementById(i)}function esc(x){return String(x==null?'':x).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function call(fn,b){return fetch(SB+'/rest/v1/rpc/'+fn,{method:'POST',headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()})}
var DONE={used:'This link was already used.',expired:'This link has expired. Decide in the Review Queue instead.',decided:'Already decided, or it changed since the email went out. Check the Review Queue.',bad:'This link doesn’t work. Decide in the Review Queue instead.'};
call('review_link_get',{p_token:t}).then(function(g){
  if(!g||g.state!=='ok'){$('r-h').textContent=g&&g.state==='used'?'Already done':'Can’t use this link';$('r-msg').textContent=(g&&g.state==='used'&&g.used_action?'It was '+(g.used_action==='approve'?'approved':'rejected')+'. ':'')+(DONE[g&&g.state]||DONE.bad);return}
  $('r-h').textContent=a==='approve'?'Put this meet live?':'Reject this meet?';
  $('r-body').innerHTML='<section class="card" style="margin:18px 0"><div class="t" style="font-size:20px">'+esc(g.title)+'</div><p class="mute" style="margin:4px 0 0">'+esc([g.when,g.venue,g.host].filter(Boolean).join(' · '))+'</p>'+(g.reason?'<p style="margin:10px 0 0">Why it waited: '+esc(g.reason)+'</p>':'')+'<p style="margin:10px 0 0"><a href="/?meet='+esc(g.meet)+'">See it on the map</a></p></section>'
    +'<div class="btns"><button class="btn" type="button" id="r-go">'+(a==='approve'?'Yes, put it live':'Yes, reject it')+'</button><button class="btn line" type="button" id="r-other">'+(a==='approve'?'Reject instead':'Approve instead')+'</button></div>';
  function go(x){$('r-go').disabled=$('r-other').disabled=true;$('r-msg').textContent='Saving…';call('review_link_do',{p_token:t,p_action:x}).then(function(r){
    $('r-msg').textContent=r==='ok'?(x==='approve'?'Done. It’s live on the map.':'Done. It won’t go on the map.'):(DONE[r]||'Couldn’t save that. Try the Review Queue.');$('r-h').textContent=r==='ok'?'Done':'Not saved'},function(){$('r-msg').textContent='Couldn’t reach PetrolMeets. Try again.';$('r-go').disabled=$('r-other').disabled=false})}
  $('r-go').onclick=function(){go(a)};$('r-other').onclick=function(){go(a==='approve'?'reject':'approve')};$('r-go').focus();
},function(){$('r-h').textContent='Couldn’t load';$('r-msg').textContent='Check your connection and reload.'})})();</script>`
    + foot(cfg);
}

function buildRecaps(upcoming, past, cfg) {
  const made = [], ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(d));   // YYYY-MM-DD
  const satOf = d => { const w = fmt(d, { weekday: 'short' }), t = new Date(d).getTime(); return w === 'Fri' ? ymd(t + 864e5) : w === 'Sat' ? ymd(t) : w === 'Sun' ? ymd(t - 864e5) : null; };
  const now = Date.now(), weeks = {};
  past.concat(upcoming).filter(m => inMetro(m) && !m.private && m.status !== 'cancelled' && (m.past || new Date(endOf(m)) <= now) && now - new Date(m.starts_at) < 182 * 864e5)
    .forEach(m => { const k = satOf(m.starts_at); if (k) (weeks[k] = weeks[k] || []).push(m); });
  const keys = Object.keys(weeks).filter(k => weeks[k].length >= 2).sort().reverse();
  const label = k => { const sat = new Date(k + 'T12:00:00Z'), fri = new Date(sat.getTime() - 864e5), sun = new Date(sat.getTime() + 864e5);
    const mo = d => d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' }), dd = d => d.toLocaleDateString('en-US', { timeZone: 'UTC', day: 'numeric' });
    return (mo(fri) === mo(sun) ? `${mo(fri)} ${dd(fri)}–${dd(sun)}` : `${mo(fri)} ${dd(fri)} – ${mo(sun)} ${dd(sun)}`) + ', ' + sun.getUTCFullYear(); };
  keys.forEach((k, i) => {
    const list = weeks[k].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)), path = '/weekend/' + k + '/', L = label(k);
    const byDay = {}; list.forEach(m => { const d = fmt(m.starts_at, { weekday: 'long' }); (byDay[d] = byDay[d] || []).push(m); });
    const hosts = [...new Set(list.map(m => m.org && m.org.name).filter(Boolean))], f = hubFacts(list);
    const areas = [...new Set(list.map(m => m.area).filter(Boolean))];
    const intro = `${plural(list.length, 'car meet')} happened around Austin the weekend of ${L}${areas.length ? `, in ${areas.slice(0, 4).join(', ')}${areas.length > 4 ? ' and more' : ''}` : ''}.`
      + (hosts.length ? ` Hosts included ${hosts.slice(0, 4).join(', ')}${hosts.length > 4 ? ` and ${hosts.length - 4} more` : ''}.` : '')
      + (f.free + f.priced ? ` ${f.free} of ${f.free + f.priced} with a listed price were free.` : '');
    const newer = keys[i - 1], older = keys[i + 1], index = list.length >= 2;
    const ld = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `Austin car meets, weekend of ${L}`, url: SITE + path, description: intro, isPartOf: { '@id': SITE + '/#site' }, publisher: { '@id': SITE + '/#org' },
        mainEntity: { '@type': 'ItemList', itemListElement: list.map((m, j) => ({ '@type': 'ListItem', position: j + 1, url: SITE + '/meets/' + m.slug + '/', name: m.title })) } },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Weekends', item: SITE + '/weekend/' }, { '@type': 'ListItem', position: 2, name: L, item: SITE + path }] }]
      .concat(list.filter(m => !m.private).slice(0, 30).map(m => ({ '@context': 'https://schema.org', ...eventLd(m) })));   // Dec 26: Event items for every meet that weekend
    put(path.slice(1) + 'index.html', head({ title: `Austin car meets: weekend of ${L} | PetrolMeets`, desc: intro.slice(0, 155), path, ld, on: 'meets', extra: index ? '' : '<meta name="robots" content="noindex,follow">' })
      + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">Weekend recap · ${plural(list.length, 'meet')}</div><h1>Austin car meets: ${esc(L)}</h1><p style="max-width:68ch">${esc(intro)}</p>`
      + Object.entries(byDay).map(([d, l]) => `<h2>${esc(d)}</h2><ul class="list">${l.map(m => cardLi(m, true)).join('')}</ul>`).join('')
      + `<h2>What’s next</h2><p>See <a href="/car-meets/this-weekend/">car meets this weekend</a> or <a href="/meets/">every upcoming Austin meet</a>.</p>`
      + `<p class="mute" style="margin-top:22px">${newer ? `<a href="/weekend/${newer}/">← ${esc(label(newer))}</a>` : ''}${newer && older ? ' · ' : ''}${older ? `<a href="/weekend/${older}/">${esc(label(older))} →</a>` : ''}${newer || older ? ' · ' : ''}<a href="/weekend/">All weekends</a></p>`
      + `</main>` + foot(cfg));
    made.push({ path, upcoming: 0, index, weekend: true, label: L, n: list.length });
  });
  if (keys.length) {
    put('weekend/index.html', head({ title: 'Austin car meet weekends | PetrolMeets', desc: 'Every weekend of car meets around Austin, Texas: what happened, where, and who hosted.', path: '/weekend/', on: 'meets',
      ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Austin car meet weekends', url: SITE + '/weekend/', isPartOf: { '@id': SITE + '/#site' } }] })
      + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">Weekend recaps</div><h1>Austin car meet weekends</h1><p style="max-width:68ch">What happened around Austin each weekend: every meet, cruise and car show from Friday to Sunday. Looking for what’s on? See <a href="/car-meets/this-weekend/">this weekend</a>.</p>`
      + `<ul class="list">${made.map(w => `<li><a class="card" href="${w.path}"><div class="t">${esc(w.label)}</div><span class="mute">${plural(w.n, 'meet')}</span></a></li>`).join('')}</ul></main>` + foot(cfg));
    made.push({ path: '/weekend/', upcoming: 0, index: true });
  }
  return made;
}

function buildHubs(upcoming, past, cfg) {
  const all = upcoming.concat(past), pub = m => !m.private, made = [], up = l => l.filter(m => m.status !== 'cancelled'), cut = (l, n) => l.slice(0, n);
  const lists = [];   // [path, title, list, kind, key]
  // Areas, Austin included (Dec 15: /car-meets/austin/ was a 404)
  const areas = {}; all.filter(m => m.area && inMetro(m)).forEach(m => { (areas[areaKey(m)] = areas[areaKey(m)] || { name: m.area, list: [] }).list.push(m); });
  Object.entries(areas).forEach(([k, a]) => { if (a.list.length >= 3) { HUB.area[k] = '/car-meets/' + k + '/'; lists.push({ kind: 'area', key: k, name: a.name, list: a.list }); } });
  // Scenes
  const scenes = {}; all.filter(inMetro).forEach(m => (m.scenes || []).forEach(x => { const k = String(x).toLowerCase(); if (SCENE_NAMES[k]) (scenes[k] = scenes[k] || []).push(m); }));
  Object.entries(scenes).forEach(([k, l]) => { if (l.length >= 3) { HUB.scene[k] = '/car-meets/' + slugify(SCENE_NAMES[k]) + '/'; lists.push({ kind: 'scene', key: k, name: SCENE_NAMES[k], list: l }); } });
  // Hosts
  const hosts = {}; all.filter(m => hostKey(m)).forEach(m => { const k = hostKey(m); (hosts[k] = hosts[k] || { org: m.org, list: [] }).list.push(m); });
  Object.entries(hosts).forEach(([k, h]) => { HUB.host[k] = '/hosts/' + k + '/'; });
  const browse = () => [['/car-meets/this-weekend/', 'This weekend'], ['/car-meets/cars-and-coffee/', 'Cars and coffee']].concat(HUB.more)
    .concat(lists.filter(x => x.kind === 'scene').map(x => [HUB.scene[x.key], x.name + ' meets']))
    .concat(lists.filter(x => x.kind === 'area').map(x => [HUB.area[x.key], x.name]));
  const now = Date.now(), byTime = (a, b) => new Date(a.starts_at) - new Date(b.starts_at);
  const split = l => [l.filter(m => !m.past && new Date(endOf(m)) > now).sort(byTime), l.filter(m => m.past || new Date(endOf(m)) <= now).sort((a, b) => -byTime(a, b))];
  const emit = (path, o) => { put(path.slice(1) + 'index.html', hubPage({ ...o, path, cfg, links: browse().filter(([u]) => u !== path) })); made.push({ path, upcoming: o.up.length, index: o.index !== false, label: o.crumb }); };
  lists.forEach(x => { const [u, p] = split(x.list), upl = up(u);
    if (x.kind === 'area') emit(HUB.area[x.key], { title: `Car meets in ${x.name}, TX | PetrolMeets`, desc: `${plural(upl.length, 'car meet')} coming up in and around ${x.name}, Texas: cars and coffee, cruises and car shows, with times, places and hosts.`, kicker: `${x.name}, TX · ${upl.length} coming up`, script: 'Car meets in', h1: x.name.toUpperCase(), intro: `Every car meet, cruise and car show in ${x.name} that PetrolMeets knows about, upcoming and recent. ${hubFacts(x.list).day ? `Most happen on ${hubFacts(x.list).day}s.` : ''} Austin is a short drive away, so check the full Austin list too.`, up: upl, past: p, faq: faqFor(`car meets in ${x.name}`, x.list, upl), crumb: x.name, index: upl.length > 0 });
    else emit(HUB.scene[x.key], { answer: upl.length ? `${x.name} meets in Austin coming up: ${whoWhenD(upl)}${upl.length > 3 ? ` and ${upl.length - 3} more` : ''}.` : `No ${x.name} meets are on the Austin calendar right now. New meets go up every night.`, title: `${x.name} meets in Austin, TX | PetrolMeets`, desc: `${plural(upl.length, x.name + ' meet')} coming up around Austin, Texas, plus recent ones. Times, places and hosts.`, kicker: `Austin, TX · ${x.name} · ${upl.length} coming up`, script: x.name + ' meets in', h1: 'AUSTIN', intro: `Car meets around Austin where ${x.name} builds are the focus, or listed by the host as part of the scene. Most meets welcome every car; these are the ones that call out ${x.name}.`, up: upl, past: p, faq: faqFor(`${x.name} meets around Austin`, x.list, upl), crumb: x.name + ' meets', index: upl.length > 0 });
  });
  // Cars and coffee + this weekend (always built)
  { const l = all.filter(m => inMetro(m) && isCoffee(m)), [u, p] = split(l), upl = up(u);
    const satD = (() => { for (let i = 0; i < 7; i++) { const d = new Date(now + i * 864e5); if (fmt(d, { weekday: 'short' }) === 'Sat') return d; } })(), satK = fmt(satD, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const sat = upl.filter(m => fmt(m.starts_at, { year: 'numeric', month: '2-digit', day: '2-digit' }) === satK), satL = fmt(satD, { month: 'long', day: 'numeric' });
    const coffeeAnswer = sat.length ? `Cars and coffee in Austin this Saturday, ${satL}: ${whoWhen(sat)}${sat.length > 3 ? ` and ${sat.length - 3} more` : ''}.`
      : `No cars and coffee is listed around Austin for this Saturday, ${satL}, yet.${upl[0] ? ` The next one is ${upl[0].title}, ${fmt(upl[0].starts_at, { weekday: 'long', month: 'short', day: 'numeric' })} at ${tm(upl[0])}${upl[0].area ? ' in ' + upl[0].area : ''}.` : ''}`;
    emit('/car-meets/cars-and-coffee/', { answer: coffeeAnswer, title: 'Cars and coffee in Austin, TX | PetrolMeets', desc: `${plural(upl.length, 'cars and coffee')} coming up around Austin, Texas, with times, places and hosts.`, kicker: `Austin, TX · ${upl.length} coming up`, script: 'Cars and coffee in', h1: 'AUSTIN', intro: 'Morning meets around Austin: coffee, a parking lot and every kind of car. Upcoming and recent cars and coffee meets, from the big monthly shows to small neighborhood ones.', up: upl, past: p, faq: faqFor('cars and coffee meets around Austin', l, upl), crumb: 'Cars and coffee' }); }
  { const ymdKey = d => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' }), want = new Set();
    for (let i = 0; i < 7; i++) { const d = new Date(now + i * 864e5), w = fmt(d, { weekday: 'short' }); if (['Fri', 'Sat', 'Sun'].includes(w)) want.add(ymdKey(d)); if (w === 'Sun') break; }
    const l = up(upcoming).filter(m => inMetro(m) && want.has(ymdKey(m.starts_at))).sort(byTime);
    const wr = weekendRange(now);
    const wkAnswer = l.length ? `Car meets in Austin this weekend, ${wr.long}: ${plural(l.length, 'meet')}, including ${whoWhen(l)}${l.length > 3 ? ` and ${l.length - 3} more` : ''}.`
      : `No car meets are listed around Austin yet for this weekend, ${wr.long}. New meets go up every night.`;
    emit('/car-meets/this-weekend/', { answer: wkAnswer, events: true, title: `Car meets in Austin this weekend (${wr.short}) | PetrolMeets`, desc: `${plural(l.length, 'car meet')} around Austin this weekend, ${wr.short}: Friday nights, Saturday meets and Sunday cars and coffee. Updated every night.`, kicker: `Austin, TX · this weekend · ${l.length} meets`, script: 'This weekend in', h1: 'AUSTIN', intro: 'Every car meet, cruise and car show around Austin from Friday to Sunday. The list updates every night, and the free weekly email sends it every Thursday.', up: l, past: [], faq: faqFor('car meets in Austin this weekend', l, l), crumb: 'This weekend' }); }

  // Dec 16: the other ways people search: car shows, cruises, night meets, by day of the week, by month.
  // Same rules as the other hubs: built with 3+ meets, in the sitemap only while something is coming up (month pages: 3+ meets).
  const hourOf = m => +fmt(m.starts_at, { hour: 'numeric', hour12: false }) % 24, wd = m => fmt(m.starts_at, { weekday: 'short' });
  const TOPICS = [
    { key: 'car-shows', label: 'Car shows', test: m => m.kind === 'event' || /\bshows?\b|concours|show\s*(&|and)\s*shine/i.test(m.title || ''), title: 'Car shows in Austin, TX', script: 'Car shows in', place: 'car shows around Austin',
      intro: 'Car shows around Austin: charity shows, club and dealership shows, judged shows and show-and-shines. Entry prices, times and places, upcoming and recent.' },
    { key: 'cruises', label: 'Cruises', test: m => m.kind === 'drive' || /cruise|rally|road\s*trip/i.test(m.title || ''), title: 'Car cruises in Austin, TX', script: 'Car cruises in', place: 'car cruises around Austin',
      intro: 'Group drives and cruises around Austin and the Hill Country: where they start, when they roll out and who runs them.' },
    { key: 'night-meets', label: 'Night meets', test: m => !m.time_tbd && hourOf(m) >= 17, title: 'Night car meets in Austin, TX', script: 'Night meets in', place: 'night car meets around Austin',
      intro: 'Evening and night car meets around Austin, starting at 5 pm or later. Lit lots, food trucks and late crowds. Upcoming and recent.' },
    { key: 'friday-night', label: 'Friday night meets', test: m => wd(m) === 'Fri' && !m.time_tbd && hourOf(m) >= 16, title: 'Friday night car meets in Austin, TX', script: 'Friday nights in', place: 'Friday night car meets around Austin',
      intro: 'Car meets around Austin on Friday evenings, the start of the weekend. Upcoming and recent, with times, places and hosts.' },
    { key: 'saturday', label: 'Saturday meets', test: m => wd(m) === 'Sat', title: 'Saturday car meets in Austin, TX', script: 'Saturdays in', place: 'Saturday car meets around Austin',
      intro: 'Every car meet around Austin that happens on a Saturday: morning cars and coffee, afternoon shows and Saturday night meets.' },
    { key: 'sunday', label: 'Sunday meets', test: m => wd(m) === 'Sun', title: 'Sunday car meets in Austin, TX', script: 'Sundays in', place: 'Sunday car meets around Austin',
      intro: 'Car meets around Austin on Sundays, mostly morning cars and coffee. Upcoming and recent, with times, places and hosts.' },
  ];
  const metroAll = all.filter(m => inMetro(m) && pub(m));
  const topicLists = TOPICS.map(t => ({ ...t, list: metroAll.filter(t.test) })).filter(t => t.list.length >= 3);
  topicLists.forEach(t => HUB.more.push(['/car-meets/' + t.key + '/', t.label]));
  const ym = d => fmt(d, { year: 'numeric', month: '2-digit' }).replace(/(\d+)\/(\d+)/, '$2-$1');   // YYYY-MM in Central time
  const months = {}; metroAll.forEach(m => { (months[ym(m.starts_at)] = months[ym(m.starts_at)] || []).push(m); });
  const thisMonth = ym(now), monthName = k => new Date(k + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const addMo = (k, n) => { const [y, mo] = k.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
  const nextTwo = [addMo(thisMonth, 1), addMo(thisMonth, 2)];   // Dec 29 (Grok): the next two months always get a page
  nextTwo.forEach(k => { months[k] = months[k] || []; });
  const monthKeys = Object.keys(months).filter(k => (months[k].length >= 3 || nextTwo.includes(k) || k === thisMonth && months[k].length) && k >= ym(now - 120 * 864e5) && k <= ym(now + 75 * 864e5)).sort();
  const monthPath = k => '/car-meets/' + slugify(monthName(k)) + '/';
  monthKeys.filter(k => k >= thisMonth).slice(0, 2).forEach(k => HUB.more.push([monthPath(k), monthName(k)]));
  const dayK = d => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
  topicLists.forEach(t => { const [u, p] = split(t.list), upl = up(u), path = '/car-meets/' + t.key + '/';
    let answer;
    if (t.key === 'night-meets') { const tn = upl.filter(m => dayK(m.starts_at) === dayK(now)), when = fmt(now, { weekday: 'long', month: 'long', day: 'numeric' });
      answer = tn.length ? `Car meets near Austin tonight (${when}): ${whoWhen(tn)}${tn.length > 3 ? ` and ${tn.length - 3} more` : ''}.`
        : `No night car meets are listed near Austin for tonight (${when}).${upl[0] ? ` The next one is ${upl[0].title}, ${fmt(upl[0].starts_at, { weekday: 'long', month: 'short', day: 'numeric' })} at ${tm(upl[0])}${upl[0].area ? ' in ' + upl[0].area : ''}.` : ''}`; }
    emit(path, { answer, title: t.title + ' | PetrolMeets', desc: `${plural(upl.length, t.place.replace(/ around Austin$/, '').replace(/s$/, ''), t.place.replace(/ around Austin$/, ''))} coming up around Austin, Texas, plus recent ones. Times, places and hosts.`,
      kicker: `Austin, TX · ${t.label} · ${upl.length} coming up`, script: t.script, h1: 'AUSTIN', intro: t.intro, up: upl, past: p, faq: faqFor(t.place, t.list, upl), crumb: t.label, index: upl.length > 0 || p.length >= 3 }); });
  monthKeys.forEach((k, i) => { const l = months[k], [u, p] = split(l), upl = up(u), name = monthName(k), cur = k === thisMonth, fut = k > thisMonth;
    const f = hubFacts(l), prev = monthKeys[i - 1], next = monthKeys[i + 1];
    const intro = !l.length ? `No car meets are listed around Austin for ${name} yet. Hosts post most meets two to four weeks ahead, so check back; new meets go up every night.` : `${plural(l.length, 'car meet')} around Austin in ${name}${fut ? ', on the calendar so far' : ''}. Every meet, cruise and car show PetrolMeets has listed for the month, with times, places and hosts.`
      + (f.day ? ` The busiest day is ${f.day}.` : '') + (f.free + f.priced ? ` ${f.free} of ${f.free + f.priced} with a listed price ${fut || cur ? 'are' : 'were'} free.` : '')
      + (prev || next ? ` See also ${[prev && monthName(prev), next && monthName(next)].filter(Boolean).join(' and ')}.` : '');
    const introHtml = esc(intro).replace(/See also (.+)\.$/, (_, x) => 'See also ' + [prev, next].filter(Boolean).reduce((h, kk) => h.replace(esc(monthName(kk)), `<a href="${monthPath(kk)}">${esc(monthName(kk))}</a>`), x) + '.');
    emit(monthPath(k), { title: `Car meets in Austin, ${name} | PetrolMeets`, desc: intro.slice(0, 155), kicker: `Austin, TX · ${name} · ${plural(l.length, 'meet')}`, script: 'Car meets in Austin', h1: name.toUpperCase(),
      intro, introHtml, up: upl, past: p, pastMax: 60, pastHead: upl.length ? `Earlier in ${name}` : `${name} on PetrolMeets`, empty: fut || cur ? '' : `${name} is over. Every meet from that month is listed below.`,
      faq: l.length ? faqFor(`car meets around Austin in ${name}`, l, upl) : [], crumb: name, index: l.length > 0 }); });
  // Host pages + the badge hosts can put on their own site / link in bio
  const hostRows = [];
  Object.entries(hosts).forEach(([k, h]) => { const [u, p] = split(h.list), upl = up(u), path = '/hosts/' + k + '/', o = h.org, ig = o.handle ? String(o.handle).replace(/^@/, '') : '';
    const status = o.status === 'promoter' ? '★ PetrolMeets Promoter' : h.list.some(m => m.verified) ? '✓ Verified host' : 'Host';
    const sc = [...new Set(h.list.flatMap(m => (m.scenes || []).map(x => String(x).toLowerCase())).filter(x => SCENE_NAMES[x]))].map(x => SCENE_NAMES[x]);
    const snippet = `<a href="${SITE}${path}">See our meets on PetrolMeets</a>`;
    const ld = [{ '@context': 'https://schema.org', '@type': 'Organization', name: o.name || ig, url: SITE + path, ...(ig ? { sameAs: ['https://www.instagram.com/' + ig + '/'] } : {}),
        event: upl.slice(0, 20).map(eventLd) },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Meets', item: SITE + '/meets/' }, { '@type': 'ListItem', position: 2, name: o.name || ig, item: SITE + path }] }];
    const total = h.list.length, idx = upl.length > 0 || total >= 2;
    put(path.slice(1) + 'index.html', head({ title: `${o.name || ig} car meets | PetrolMeets`, desc: `Upcoming and past car meets hosted by ${o.name || ig}${ig ? ' (@' + ig + ')' : ''} around Austin, Texas.${sc.length ? ' ' + sc.join(', ') + '.' : ''}`, path, ld, on: 'meets', extra: idx ? '' : '<meta name="robots" content="noindex,follow">' })
      + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">${esc(status)} · ${plural(total, 'meet')} on PetrolMeets</div><h1>${esc(o.name || ig)}${o.status === 'promoter' ? ' <span class="tick" title="PetrolMeets Promoter">★</span>' : ''}</h1>`
      + `<p>${ig ? `<a href="https://www.instagram.com/${esc(ig)}/" rel="noopener">@${esc(ig)} on Instagram</a>` : ''}${sc.length ? (ig ? ' · ' : '') + esc(sc.join(', ')) : ''}</p>`
      + (psOf(h.list[0]) && h.list[0].host_score != null ? `<p><b>Host PetrolScore ${esc(h.list[0].host_score)}</b> <span class="mute">(${esc(h.list[0].host_ratings)} ratings from drivers who checked in)</span></p>` : '')
      + `<h2>Coming up</h2>` + (upl.length ? `<ul class="list">${upl.map(m => cardLi(m)).join('')}</ul>` : `<p class="mute">No meets on the calendar right now.</p>`)
      + (calHosts.has(k) ? `<section class="card" style="margin-top:22px"><b style="font-size:19px">Add ${esc(o.name || 'this host')} to your calendar</b><p class="mute" style="margin:6px 0 0">Subscribe once. New dates, time changes and cancellations show up on their own.</p>${subscribeBtns('host-' + k + '.ics', (o.name || '@' + ig) + ' · PetrolMeets')}</section>` + COPY_JS : '')
      + (p.length ? `<h2>Past meets</h2><ul class="list">${p.slice(0, 20).map(m => cardLi(m, true)).join('')}</ul>` : '')
      + `<section class="card" style="margin-top:32px"><b style="font-size:19px">Run ${esc(o.name || 'this crew')}?</b><p class="mute" style="margin:6px 0 12px">Claim this page to update your meets yourself: change a time, cancel a date, fix the details.</p><p style="margin:0 0 16px"><a class="btn" href="/host/${ig ? '?h=' + encodeURIComponent(ig) : ''}">Claim this page →</a></p>`
      + `<label for="pm-badge" style="font-weight:700">Add this link to your website or link in bio</label><textarea id="pm-badge" readonly rows="2" style="width:100%;margin-top:6px;padding:10px;border-radius:10px;border:1px solid var(--rule);background:var(--well);color:var(--ink);font:15px ui-monospace,monospace" onclick="this.select()">${esc(snippet)}</textarea></section>`
      + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg));
    made.push({ path, upcoming: upl.length, index: idx });
    hostRows.push({ path, name: o.name || '@' + ig, ig, status, sc, up: upl.length, total, idx, next: upl[0] || null });
  });
  // Dec 29 (Grok): /hosts/ was a 404 while every host page sat in the sitemap. One page that lists them all.
  { const rows = hostRows.filter(r => r.idx).sort((a, b) => (b.up - a.up) || (b.total - a.total) || a.name.localeCompare(b.name));
    const ld = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Car meet hosts around Austin', url: SITE + '/hosts/', isPartOf: { '@type': 'WebSite', name: 'PetrolMeets', url: SITE },
        mainEntity: { '@type': 'ItemList', numberOfItems: rows.length, itemListElement: rows.map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: r.name, url: SITE + r.path })) } },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Meets', item: SITE + '/meets/' }, { '@type': 'ListItem', position: 2, name: 'Hosts', item: SITE + '/hosts/' }] }];
    put('hosts/index.html', head({ title: 'Car meet hosts around Austin | PetrolMeets', desc: `The ${plural(rows.length, 'crew')} and hosts behind the car meets on PetrolMeets around Austin, Texas, with what each one has coming up.`, path: '/hosts/', ld, on: 'meets' })
      + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><div class="k">Austin, TX · ${plural(rows.length, 'host')}</div><h1>All hosts</h1>`
      + `<p style="max-width:62ch">The crews, shops and clubs behind the meets on PetrolMeets. Hosts with something coming up are listed first.</p>`
      + `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin-top:20px">${rows.map(r => `<div class="card" style="display:flex;flex-direction:column;gap:6px"><a href="${r.path}" style="font-size:20px;font-weight:800;color:var(--ink)">${esc(r.name)}</a>`
        + `<span class="mute">${esc([r.status, r.up ? plural(r.up, 'meet') + ' coming up' : plural(r.total, 'meet') + ' on PetrolMeets', r.sc.join(', ')].filter(Boolean).join(' · '))}</span>`
        + (r.next ? `<p style="margin:0">Next: <a href="/meets/${r.next.slug}/">${esc(r.next.title)}</a>, ${esc(fmt(r.next.starts_at, { weekday: 'short', month: 'short', day: 'numeric' }))}</p>` : '') + `</div>`).join('')}</div>`
      + `<section class="card" style="margin-top:32px"><b style="font-size:19px">Run meets?</b><p class="mute" style="margin:6px 0 12px">Claim your page to fix a time, cancel a date or update your details yourself.</p><p style="margin:0"><a class="btn" href="/promoters/">For promoters →</a></p></section>`
      + `<div style="margin-top:28px">${getApp(cfg)}</div></main>` + foot(cfg));
    made.push({ path: '/hosts/', upcoming: rows.length, index: rows.length > 0, label: 'All hosts' }); }
  return made;
}


// ---------- policy pages: accessibility, cookies, copyright, advertising, ratings, safety, and a legal hub ----------
const POLICY_UPDATED = 'December 11, 2026';
const MAILTO = (subj) => `<a href="mailto:info@petrolmeets.com?subject=${encodeURIComponent(subj)}">info@petrolmeets.com</a>`;
const ADDR = 'PetrolMeets LLC, 4228 Rimrock Rose Ln, Georgetown, TX 78628';
const POLICIES = [
  { path: '/accessibility/', name: 'Accessibility statement', desc: 'How PetrolMeets works for people with disabilities, what we know isn’t perfect yet, and how to tell us about a problem.', body: () => `
<p>We want everyone to be able to find a car meet on PetrolMeets, including people who use a screen reader, a keyboard, voice control, zoom or other assistive technology.</p>
<h2>Our standard</h2>
<p>We aim to meet the <a href="https://www.w3.org/TR/WCAG22/">Web Content Accessibility Guidelines (WCAG) 2.2, Level AA</a>, which includes WCAG 2.1 Level AA. That’s the standard most U.S. accessibility rules point to.</p>
<h2>What we’ve done</h2>
<ul><li>Text and buttons meet WCAG contrast levels in both the light and dark looks.</li><li>Every page works with a keyboard alone, has a “Skip to content” link and shows a clear outline on whatever has focus.</li><li>Pop-ups take focus when they open, keep it inside, close with Esc and hand focus back when they close.</li><li>Pages reflow on screens as narrow as 320 pixels and with text zoomed to 200%, with no sideways scrolling.</li><li>Links inside text are underlined, form fields have labels, and sign-up results are announced to screen readers.</li><li>Animations are short, never flash, and switch off if you turn on “reduce motion” on your device. The moving sponsor strip has a pause button.</li></ul>
<h2>What isn’t perfect yet</h2>
<ul><li><b>The map.</b> The interactive map can’t be fully used with a keyboard or a screen reader. Every meet on it is also in the <a href="/meets/">meets list</a> and on its own page with the date, time, address and directions, and those work with assistive technology.</li><li><b>Flyers and photos from organisers and members</b> may not have text descriptions. The key details from a flyer are written out on the meet page.</li><li><b>Other sites we link to,</b> such as Instagram, map apps and payment pages, are run by other companies and follow their own accessibility practices.</li></ul>
<h2>How we check</h2>
<p>We test with automated tools (axe-core) and by hand: keyboard-only use, zoom and reflow, text spacing, color contrast and reduced motion. Our last full review was on ${POLICY_UPDATED}. We check new features before they go live.</p>
<h2>Tell us about a problem</h2>
<p>If something on PetrolMeets is hard or impossible for you to use, email ${MAILTO('Accessibility')} with the page and what happened. We reply within 5 business days. If we can’t fix it right away, we’ll get you the information another way, for example by sending you a meet’s details by email.</p>
<p>By mail: ${ADDR}.</p>` },
  { path: '/cookies/', name: 'Cookies and local storage', desc: 'What PetrolMeets stores on your device, what other services see when you visit, and how to clear it.', body: () => `
<p>PetrolMeets doesn’t use advertising cookies and doesn’t track you across other websites. We store a few small things on your device so the site works the way you set it.</p>
<h2>What we store on your device</h2>
<table class="tbl"><thead><tr><th>Name</th><th>What it does</th><th>How long</th></tr></thead><tbody>
<tr><td>pm-theme</td><td>Remembers whether you chose the light or dark look.</td><td>Until you clear it</td></tr>
<tr><td>pm-intro</td><td>Remembers that you’ve seen the homepage intro, so it doesn’t replay on every page.</td><td>Until you close the tab</td></tr>
<tr><td>pm-vid</td><td>A random ID, not linked to your name or account, used to count visits and see which pages are used.</td><td>Until you clear it</td></tr>
<tr><td>Sign-in session</td><td>Keeps you signed in, in the app only.</td><td>Until you sign out</td></tr>
</tbody></table>
<h2>Other services you connect to</h2>
<ul><li><b>Cloudflare Turnstile</b> checks that a person, not a bot, is sending a form, and may set its own cookie.</li><li><b>Map tiles</b> come from OpenFreeMap and <b>fonts</b> from Google Fonts. Like any website, they see your IP address and browser when your device downloads them.</li><li><b>Stripe</b> runs checkout pages and sets its own cookies there.</li><li><b>Instagram, map apps and other sites</b> we link to set their own cookies once you open them.</li></ul>
<h2>Your choices</h2>
<p>You can clear or block these in your browser settings. The site still works; it just forgets your look and shows the intro again. For everything else about your data, see our <a href="/privacy/">Privacy Policy</a>.</p>` },
  { path: '/copyright/', name: 'Copyright and takedown policy', desc: 'How to report content on PetrolMeets that uses your photos, flyers or other work without permission, and how to send a counter-notice.', body: () => `
<p>We respect creators. Organisers, photographers and members should only post work they own or have permission to use. If you find your work on PetrolMeets without permission, tell us and we’ll take it down.</p>
<h2>Quick removals</h2>
<p>For a flyer, photo or listing of yours that you’d like removed, the fastest way is to email ${MAILTO('Remove my content')} with the link. You don’t need an account.</p>
<h2>Formal copyright notices (DMCA)</h2>
<p>Send a written notice to our designated agent that includes:</p>
<ul><li>Your physical or electronic signature</li><li>The work you say is infringed</li><li>The material on PetrolMeets and its link</li><li>Your name, address, phone and email</li><li>A statement that you believe in good faith the use isn’t authorised by you, your agent or the law</li><li>A statement, under penalty of perjury, that your notice is accurate and that you own the copyright or are authorised to act for the owner</li></ul>
<p><b>Designated copyright agent:</b> Copyright Agent, PetrolMeets LLC, 4228 Rimrock Rose Ln, Georgetown, TX 78628 · Phone: <a href="tel:+15126775714">(512) 677-5714</a> · Email: ${MAILTO('Copyright notice')}</p>
<h2>What happens next</h2>
<p>We remove or disable the material promptly and tell the person who posted it. If your content was removed and you believe that was a mistake, you can send a counter-notice as described in section 14 of our <a href="/terms/">Terms of Service</a>. Accounts that repeatedly infringe are closed.</p>
<p>Sending a false notice or counter-notice can make you liable for damages, so please be sure before you send one.</p>` },
  { path: '/advertising-policy/', name: 'Advertising and sponsored content policy', desc: 'How ads, sponsored meets and sponsored posts are labelled on PetrolMeets, what we accept and what we never run.', body: () => `
<p>Ads and sponsors keep PetrolMeets free. Here is how we keep them honest.</p>
<h2>Always labelled</h2>
<p>Every paid placement says so: “Sponsored”, “Partner” or “Featured”. Sponsored magazine posts live under <a href="/sponsored/">Sponsored</a> and are labelled at the top. If we’re paid to feature a meet, a business or a product, we say so, as the FTC’s endorsement rules require.</p>
<h2>No personal targeting</h2>
<p>Ads aren’t targeted using your personal data or where you’ve been. They’re picked only by the area of the map on screen. Members under 18 don’t see ads. Advertisers get totals (views and taps), never your personal data.</p>
<h2>Every sponsor is checked by hand</h2>
<p>We review every sponsor before it runs. We don’t accept ads for:</p>
<ul><li>Parts or services that remove or disable emissions equipment, or anything sold to break traffic, noise or vehicle-equipment laws (such as radar or laser jammers)</li><li>Street racing, street takeovers or other illegal driving</li><li>Tobacco, vaping, cannabis or THC products, or alcohol</li><li>Firearms, weapons or explosives</li><li>Gambling, adult content, or get-rich-quick and crypto schemes</li><li>Political or issue ads</li><li>Anything misleading, unsafe or unlawful</li></ul>
<p>We may refuse or remove any ad. If we can’t run a paid placement, the sponsor gets a full refund. We don’t endorse advertisers, and your dealings with them are between you and them.</p>
<h2>Questions or a complaint about an ad</h2>
<p>Email ${MAILTO('Ad question')}. Want to sponsor PetrolMeets? See <a href="/advertise/">Advertise</a>.</p>` },
  { path: '/ratings-policy/', name: 'PetrolScore ratings policy', desc: 'How PetrolScore ratings work, who can rate a meet, and how we keep ratings honest.', body: () => `
<p>PetrolScore helps you decide if a meet is worth the drive. It only works if ratings are real.</p>
<h2>Who can rate</h2>
<ul><li>Only members who checked in at the meet, from 48 hours after it ends.</li><li>One rating per member per meet. Hosts can’t rate their own meets.</li></ul>
<h2>How scores are shown</h2>
<ul><li>A meet or host shows a PetrolScore once it has at least 10 ratings. Until then it shows “New”.</li><li>Only averages are shown. Nobody, including the host, can see who gave which score.</li><li>Hosts can reply once, publicly.</li></ul>
<h2>Keeping it honest</h2>
<ul><li>Hosts and sponsors can’t buy, edit, hide or remove ratings, and paying doesn’t change a score.</li><li>Members get the same Miles for rating whatever score they give. Rewards are never tied to a good score.</li><li>We never remove a rating because it’s negative. We remove one only if it breaks our <a href="/terms/">Terms</a> or <a href="/guidelines/">Community Guidelines</a>, for example if it’s fake, from someone who wasn’t there, or hateful.</li><li>Fake ratings, rating trades and multiple accounts lead to removal and can close the account.</li></ul>
<h2>Report a rating or a reply</h2>
<p>Email ${MAILTO('PetrolScore report')} with the meet’s link.</p>` },
  { path: '/safety/', name: 'Safety and listings policy', desc: 'What PetrolMeets is and isn’t responsible for at meets, which events we never list, and how to report an unsafe or illegal event.', body: () => `
<p>PetrolMeets is a map and directory of car meets. We don’t organise, run, staff, insure or police the events we list. The organiser and the venue are responsible for the event, and everyone who goes is responsible for how they drive and behave.</p>
<h2>Events we never list</h2>
<ul><li>Street takeovers, street racing or racing on public roads</li><li>Events that encourage burnouts, drifting or stunts on public roads or in lots that don’t allow it</li><li>Events held somewhere without the owner’s permission, when we know it</li><li>Anything that promotes violence, weapons, drugs, or drinking and driving</li></ul>
<p>Listings found automatically are checked by software, and by a person when the software isn’t sure. If we learn a listing breaks these rules, we take it down.</p>
<h2>Before you go</h2>
<ul><li>Check the organiser’s own post: times, places and fees change.</li><li>Drive legally on the way there and back. Never race, do burnouts or show off on public roads or in the lot.</li><li>Follow the venue’s and organiser’s rules, and leave when asked.</li><li>Don’t use your phone while driving.</li></ul>
<p>Going to an event is at your own risk. See sections 4, 5 and 16 of our <a href="/terms/">Terms of Service</a>.</p>
<h2>Report a problem</h2>
<p>If a meet is unsafe, illegal, cancelled or wrong, email ${MAILTO('Report a meet')} with the link, or use Report on the meet in the app. For an emergency, call 911.</p>` },
];
const POL_CSS = '<style>.pol h2{margin:34px 0 10px}.pol p,.pol li{max-width:70ch}.pol ul{padding-left:22px}.pol li{margin:6px 0}.tbl{width:100%;border-collapse:collapse;margin:8px 0 4px;font-size:16px}.tbl th,.tbl td{text-align:left;vertical-align:top;padding:10px 8px;border-bottom:1px solid var(--rule)}.tbl th{font-weight:800}@media(max-width:600px){.tbl thead{display:none}.tbl tr{display:grid;padding:8px 0;border-bottom:1px solid var(--rule)}.tbl td{border:0;padding:2px 0}.tbl td:first-child{font-weight:800}}</style>';
function policyPage(pol, cfg) {
  const ld = { '@context': 'https://schema.org', '@type': 'WebPage', name: pol.name, url: SITE + pol.path, description: pol.desc, dateModified: '2026-12-11', publisher: { '@id': SITE + '/#org' } };
  return head({ title: pol.name + ' | PetrolMeets', desc: pol.desc, path: pol.path, ld, extra: POL_CSS })
    + `<main id="main" tabindex="-1" class="w pol" style="padding-top:36px"><div class="k">Policies</div><h1>${esc(pol.name)}</h1><p class="mute">Last updated ${POLICY_UPDATED}</p>${pol.body()}<p class="mute" style="margin-top:36px"><a href="/legal/">All policies</a></p></main>` + foot(cfg);
}
function legalHub(cfg) {
  const items = [['/terms/', 'Terms of Service', 'The agreement for using PetrolMeets: accounts, driving, convoys, billing, disputes.'], ['/privacy/', 'Privacy Policy', 'What we collect, why, who we share it with, and your rights, including under Texas law.'], ['/guidelines/', 'Community Guidelines', 'How to behave on PetrolMeets and at meets, and what gets removed.']]
    .concat(POLICIES.map(p => [p.path, p.name, p.desc]));
  return head({ title: 'Legal and policies | PetrolMeets', desc: 'Every PetrolMeets policy in one place: terms, privacy, community guidelines, accessibility, cookies, copyright, advertising, ratings and safety.', path: '/legal/', extra: POL_CSS })
    + `<main id="main" tabindex="-1" class="w pol" style="padding-top:36px"><div class="k">PetrolMeets LLC</div><h1>Legal and policies</h1><ul class="list" style="margin-top:22px">${items.map(([u, n, d]) => `<li><a class="card" href="${u}"><div class="t">${esc(n)}</div><span class="mute">${esc(d)}</span></a></li>`).join('')}</ul><p style="margin-top:26px">Questions about any policy: ${MAILTO('Policy question')}. ${ADDR}.</p></main>` + foot(cfg);
}

// ---------- run ----------
const [meetsRaw, postsRaw, cfgRaw, magRaw, pastRaw] = await Promise.all([rpc('web_meets_build'), rpc('web_posts_build'), rpc('web_config'), rpc('web_magazine_full'), rpc('web_meets_past', { p_days: 400 })]);
const cfg = cfgRaw || {};
if (cfg.app_public && (cfg.ios || cfg.android)) CTA = { href: cfg.ios || cfg.android, label: 'Get the app' };
const meets = (meetsRaw || []).filter(m => m && m.slug);
const past = (pastRaw || []).filter(m => m && m.slug && !meets.some(x => x.id === m.id));   // ended meets keep their page (no 404s)
const posts = (postsRaw || []).filter(p => p && p.slug);
const now = Date.now();
const upcoming = meets.filter(m => new Date(m.ends_at || new Date(m.starts_at).getTime() + 4 * 36e5).getTime() > now);
// Tags for upcoming meets (10 at a time; a failure just leaves the row off).
for (let i = 0; i < upcoming.length; i += 10) await Promise.all(upcoming.slice(i, i + 10).map(async m => { const t = await rpc('web_meet_tags', { p_meet: m.id }); if (Array.isArray(t)) m.tags = t; }));
console.log(`meets ${meets.length} (upcoming ${upcoming.length}) · posts ${posts.length} · magazine issues ${(magRaw && magRaw.issues || []).length}`);

const editorial = posts.filter(p => !p.sponsor), sponsoredPosts = posts.filter(p => p.sponsor);
for (const d of ['meets', 'news', 'sponsored', 'car-meets', 'hosts', 'legal', 'accessibility', 'cookies', 'copyright', 'advertising-policy', 'ratings-policy', 'safety', 'weekend', 'host', 'cal', 'calendar', 'r']) { const p = join(ROOT, d); if (existsSync(p)) rmSync(p, { recursive: true, force: true }); }
const calHosts = new Set(buildCalendars(upcoming, past));
const hubs = buildHubs(upcoming, past, cfg).concat(buildRecaps(meets, past, cfg));   // Dec 15: all built meets, so a weekend that just ended (not 'past' for 2 days yet) still gets its recap
put('meets/index.html', meetsIndex(upcoming, cfg));
for (const m of past) put('meets/' + m.slug + '/index.html', meetPage(m, upcoming.filter(o => inMetro(o) && o.status !== 'cancelled').slice(0, 6), cfg));
for (const m of meets) {
  const others = upcoming.filter(o => o.id !== m.id && inMetro(o)).slice(0, 6);
  put('meets/' + m.slug + '/index.html', meetPage(m, others, cfg));
}
put('meets/missing/index.html', head({ title: 'Meet | PetrolMeets', desc: 'Car meets in Austin.', path: '/meets/', extra: '<meta name="robots" content="noindex">' })
  + `<main id="main" tabindex="-1" class="w" style="padding-top:36px"><h1>Finding that meet…</h1><p class="mute" id="msg">One second.</p><p><a href="/meets/">See every meet</a></p></main>`
  + `<script>(async()=>{const u=(location.pathname.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\/?$/i)||[])[1];if(u){location.replace('/?meet='+u);return}const k=(location.pathname.match(/-([0-9a-f]{8})\\/?$/)||[])[1];if(!k){document.getElementById('msg').textContent='That meet isn’t on the map any more.';return}try{const r=await fetch('${SB}/rest/v1/rpc/web_meet_key',{method:'POST',headers:{apikey:'${KEY}',Authorization:'Bearer ${KEY}','Content-Type':'application/json'},body:JSON.stringify({p_key:k})});const id=await r.json();if(id&&typeof id==='string'){location.replace('/?meet='+id);return}}catch(e){}document.getElementById('msg').textContent='That meet isn’t on the map any more.'})()</script>` + foot(cfg));
put('news/index.html', newsIndex(editorial, cfg, magRaw, upcoming.filter(m => !m.private && m.status !== 'cancelled').slice(0, 10)));
all = posts; upcomingAll = upcoming;
posts.forEach(p => put(postUrl(p).slice(1) + 'index.html', postPage(p, editorial.filter(x => x.slug !== p.slug).slice(0, 4), cfg)));
// Sponsored posts used to live under /news/. Real 301s instead of meta-refresh pages (those read as soft 404s to Google).
{ const rp = join(ROOT, '_redirects'), MARK = '# --- sponsored posts moved from /news/ (written by build.mjs) ---';
  const base = (existsSync(rp) ? readFileSync(rp, 'utf8') : '').split(MARK)[0].replace(/\s+$/, '');
  const rules = sponsoredPosts.map(p => `/news/${p.slug}/   /sponsored/${p.slug}/   301!\n/news/${p.slug}   /sponsored/${p.slug}/   301!`).join('\n');
  writeFileSync(rp, base + '\n\n' + MARK + '\n' + rules + '\n'); }
put('sponsored/index.html', sponsoredIndex(sponsoredPosts, cfg));
// Dec 29 (Grok): a sample sponsored post so shops can see what they'd get. Made-up shop, labelled EXAMPLE, kept out of search.
{ const ex = { slug: 'example', title: 'What a sponsored post looks like', dek: 'A sample page for shops thinking about a sponsored post. The shop below is made up.', published_at: new Date().toISOString(),
    byline: 'PetrolMeets', read_time: 2, sponsor: { advertiser: 'Your Shop Name' },
    body_md: 'This is an example. Your real post is written with you and tells drivers who you are, what you do and why they should stop by.\n\n## What goes in a post\n\n- Your story: how the shop started and what you’re known for.\n- Photos of your work, shot by you or by us.\n- Where to find you, your hours and how to book.\n- A link to your site or booking page, marked as sponsored.\n\n## What you get\n\nA page of your own that stays up for good, a spot in the Magazine the week it goes live, and a link from your listing on PetrolMeets.\n\nEvery sponsored post is labelled at the top, as the FTC’s endorsement rules require.',
    faq: [{ q: 'Is this a real shop?', a: 'No. This page is a sample. Real sponsored posts name the business that paid for them.' }] };
  let html = postPage(ex, editorial.slice(0, 2), cfg);
  html = html.replace(/<meta name="robots"[^>]*>/g, '').replace('</head>', '<meta name="robots" content="noindex,follow"></head>')
    .replace('<main id="main" tabindex="-1" class="w" style="padding-top:40px">', '<main id="main" tabindex="-1" class="w" style="padding-top:40px"><div class="card" role="note" style="margin:0 0 20px;border:2px dashed var(--hot)"><b style="font-size:19px">EXAMPLE PAGE</b><p style="margin:6px 0 12px">This shows what a sponsored post looks like. The shop is made up and nothing here is a real offer.</p><a class="btn" href="/advertise/?package=post#order">Request a sponsored post →</a></div>');
  put('sponsored/example/index.html', html); }
put('llms.txt', llms(upcoming, posts, hubs));
put('advertise/index.html', advertisePage(cfg, await rpc('web_stats')));
for (const pol of POLICIES) put(pol.path.slice(1) + 'index.html', policyPage(pol, cfg));
put('legal/index.html', legalHub(cfg));
put('host/index.html', hostPage(cfg));
put('about/index.html', aboutPage(cfg));
put('promoters/index.html', promotersPage(cfg));
put('calendar/index.html', calendarPage(cfg));
put('r/index.html', reviewLinkPage(cfg));
put('news/preview/index.html', magPreview(cfg));
const magIssues = (magRaw && magRaw.issues) || [], magPosts = {};
posts.forEach(p => { magPosts[p.slug] = p; });
magIssues.forEach(is => put('news/' + is.slug + '/index.html', issuePage(is, magPosts, cfg)));

put('rss.xml', rss('PetrolMeets Magazine', SITE + '/news/', 'Meet recaps, builds, guides and news from the Austin car scene.', posts.slice(0, 30).map(p => ({ title: (p.sponsor ? 'Sponsored: ' : '') + p.title, link: SITE + postUrl(p), date: p.published_at, desc: p.dek || '' })), SITE + '/rss.xml'));
put('meets/rss.xml', rss('PetrolMeets: upcoming Austin car meets', SITE + '/meets/', 'Car meets, cruises and shows around Austin.', upcoming.slice(0, 60).map(m => ({ title: (noticeOf(m) ? NOTICE[noticeOf(m)] + ': ' : '') + m.title + ' · ' + fmt(m.starts_at, { weekday: 'short', month: 'short', day: 'numeric' }), link: SITE + '/meets/' + m.slug + '/', date: m.updated_at || m.starts_at, desc: meetDesc(m) })), SITE + '/meets/rss.xml'));

// Dec 26 (AI-search recency): every URL gets an accurate <lastmod>. Meets and posts use their own updated time. Every other page
// is hashed each build and compared with the last deploy's /lastmod.json: the date moves only when the page really changed.
const prevMod = await fetch(SITE + '/lastmod.json', { headers: { 'cache-control': 'no-cache' } }).then(r => r.ok ? r.json() : {}).catch(() => ({})) || {};
const nowIso = new Date().toISOString(), modState = {};
const newest = l => l.reduce((a, d) => (d && d > a ? d : a), '');
const fileMod = path => {
  const f = join(ROOT, path.slice(1), 'index.html');
  if (!existsSync(f)) return nowIso;
  const h = createHash('sha1').update(readFileSync(f, 'utf8').replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, m => m.replace(/"dateModified":"[^"]*"/g, ''))).digest('hex').slice(0, 16);
  const p = prevMod[path], d = p && p.h === h && p.d ? p.d : nowIso; modState[path] = { h, d }; return d;
};
const meetMod = newest(upcoming.map(m => iso(m.updated_at || m.starts_at))) || nowIso, postMod = newest(posts.map(p => iso(p.updated_at || p.published_at))) || nowIso;
const lm = d => `<lastmod>${d}</lastmod>`;
const urls = [['/', 'daily', '1.0'], ['/meets/', 'hourly', '0.9'], ['/news/', 'daily', '0.8'], ['/advertise/', 'weekly', '0.5'], ['/promoters/', 'monthly', '0.6'], ['/about/', 'monthly', '0.5'], ['/terms/', 'monthly', '0.2'], ['/privacy/', 'monthly', '0.2'], ['/guidelines/', 'monthly', '0.2'], ['/legal/', 'monthly', '0.2'], ['/accessibility/', 'monthly', '0.3'], ['/cookies/', 'monthly', '0.2'], ['/copyright/', 'monthly', '0.2'], ['/advertising-policy/', 'monthly', '0.2'], ['/ratings-policy/', 'monthly', '0.2'], ['/safety/', 'monthly', '0.3'], ['/calendar/', 'weekly', '0.5']].concat(sponsoredPosts.length ? [['/sponsored/', 'weekly', '0.4']] : [])
  .map(([u, f, p]) => `<url><loc>${SITE}${u}</loc>${lm(u === '/' ? newest([meetMod, postMod]) : u === '/meets/' ? meetMod : fileMod(u))}<changefreq>${f}</changefreq><priority>${p}</priority></url>`)
  .concat(hubs.filter(h => h.index).map(h => `<url><loc>${SITE}${h.path}</loc>${lm(fileMod(h.path))}<changefreq>daily</changefreq><priority>${h.path.startsWith('/hosts/') ? '0.5' : '0.8'}</priority></url>`))
  .concat(upcoming.map(m => `<url><loc>${SITE}/meets/${m.slug}/</loc>${lm(iso(m.updated_at || m.starts_at))}<changefreq>daily</changefreq><priority>0.7</priority></url>`))
  .concat(((magRaw && magRaw.issues) || []).map(is => `<url><loc>${SITE}/news/${is.slug}/</loc>${lm(fileMod('/news/' + is.slug + '/'))}<changefreq>weekly</changefreq><priority>0.6</priority></url>`))
  .concat(posts.map(p => `<url><loc>${SITE}${postUrl(p)}</loc>${lm(iso(p.updated_at || p.published_at))}<priority>0.6</priority></url>`));
put('lastmod.json', JSON.stringify(modState));
put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
put('robots.txt', `User-agent: *\nAllow: /\nDisallow: /app/\nDisallow: /admin/\nDisallow: /go/\nDisallow: /meets/missing/\nDisallow: /news/preview/\nDisallow: /health.json\nDisallow: /host/\nDisallow: /r/\n\nSitemap: ${SITE}/sitemap.xml\n`);

// Homepage: structured data + a plain list of meets/posts for crawlers, then unpack every page (see unbundle.mjs).
const desc = 'Car meets, cruises and car shows in Austin, Texas this week. Cars & coffee, JDM, Euro, trucks and more.';
const week = upcoming.filter(m => inMetro(m) && m.status !== 'cancelled' && new Date(m.starts_at) < new Date(Date.now() + 7 * 864e5));
const ldSite = { '@context': 'https://schema.org', '@graph': [ORG, { '@type': 'WebSite', '@id': SITE + '/#site', name: 'PetrolMeets', url: SITE + '/', publisher: { '@id': SITE + '/#org' } },
  { '@type': 'ItemList', name: 'Car meets in Austin this week', itemListElement: week.slice(0, 30).map((m, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + '/meets/' + m.slug + '/', name: m.title })) }] };
const seoBody = `<!--pm-seo--><div id="pm-static" style="max-width:860px;margin:0 auto;padding:24px;font-family:system-ui,sans-serif;color:#222"><h1>Every car meet in Austin. One map.</h1><p>${esc(desc)}</p><h2>Coming up</h2><ul>${upcoming.filter(inMetro).slice(0, 40).map(m => `<li><a href="/meets/${m.slug}/">${esc(m.title)}</a> · ${esc(fmt(m.starts_at, { weekday: 'short', month: 'short', day: 'numeric' }))} ${esc(tm(m))} · ${esc(m.area || '')}</li>`).join('')}</ul><p><a href="/meets/">All meets</a> · <a href="/car-meets/this-weekend/">This weekend</a> · <a href="/car-meets/cars-and-coffee/">Cars and coffee</a>${HUB.more.map(([u, t]) => ` · <a href="${u}">${esc(t)}</a>`).join('')} · <a href="/news/">Magazine</a> · <a href="/sponsored/">Sponsored posts</a> · <a href="/advertise/">Advertise</a></p>${posts.length ? `<h2>Magazine</h2><ul>${posts.slice(0, 6).map(p => `<li><a href="${esc(postUrl(p))}">${esc(p.title)}</a></li>`).join('')}</ul>` : ''}</div><!--/pm-seo-->`;
unbundle(ROOT, { seo: {
  head: `<link rel="alternate" type="application/rss+xml" title="PetrolMeets News" href="${SITE}/rss.xml"><script type="application/ld+json">${JSON.stringify(ldSite).replace(/</g, '\\u003c')}</script>`,
  body: '<noscript>' + seoBody.replace(/<!--\/?pm-seo-->/g, '') + '</noscript>',
} });
// ---------- site health (Dec 12): every build checks what Google reads, and writes /health.json for the weekly bot report ----------
// Checks each sitemap URL: the page exists, isn't noindex, and its JSON-LD parses. Meet pages also get Google's Event checks
// (name, startDate, location with an address, endDate after startDate, image, eventStatus, organizer, description).
{
  const sm = readFileSync(join(ROOT, 'sitemap.xml'), 'utf8'), locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(x => x[1]);
  const errors = [], warnings = []; let events = 0;
  for (const u of locs) {
    const rel = u.replace(SITE, '').replace(/^\//, ''), f = join(ROOT, rel.endsWith('/') || rel === '' ? rel + 'index.html' : rel);
    if (!existsSync(f)) { errors.push({ url: u, problem: 'in the sitemap but the page is missing' }); continue; }
    const html = readFileSync(f, 'utf8');
    if (/<meta name="robots" content="noindex/.test(html)) errors.push({ url: u, problem: 'in the sitemap but marked noindex' });
    for (const [, raw] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      let j; try { j = JSON.parse(raw); } catch (e) { errors.push({ url: u, problem: 'structured data is not valid JSON' }); continue; }
      for (const ev of [].concat(j['@graph'] || j).filter(x => x && x['@type'] === 'Event')) {
        events++;
        const loc = ev.location || {}, ad = loc.address || {};
        const miss = ['name', 'startDate'].filter(k => !ev[k]);
        if (!loc.name) miss.push('location.name');
        if (!(ad.streetAddress || ad.addressLocality)) miss.push('location.address');
        if (miss.length) errors.push({ url: u, problem: 'Event is missing ' + miss.join(', ') });
        if (ev.endDate && ev.startDate && new Date(ev.endDate) < new Date(ev.startDate)) errors.push({ url: u, problem: 'Event ends before it starts' });
        const rec = ['endDate', 'image', 'eventStatus', 'organizer', 'description'].filter(k => !ev[k]);
        if (rec.length && /\/meets\/[^/]+\/$/.test(u)) warnings.push({ url: u, problem: 'Event is missing recommended ' + rec.join(', ') });   // hub copies of an Event would repeat the same note
      }
    }
  }
  put('health.json', JSON.stringify({ built_at: new Date().toISOString(), pages: locs.length, events, errors: errors.slice(0, 50), error_count: errors.length,
    warnings: warnings.slice(0, 20), warning_count: warnings.length }, null, 1));
  console.log('health', locs.length, 'pages', events, 'events', errors.length, 'errors', warnings.length, 'warnings');
}
const INDEXNOW_KEY = '6f1d2c9a8b7e4f30a5c1d9e2b4f7a683';
put(INDEXNOW_KEY + '.txt', INDEXNOW_KEY);
if (process.env.CONTEXT === 'production') {
  const fresh = upcoming.filter(m => Date.now() - new Date(m.updated_at || 0).getTime() < 3 * 36e5).map(m => SITE + '/meets/' + m.slug + '/');
  const daily = +fmt(new Date(), { hour: 'numeric', hour12: false }) === 5 ? [SITE + '/', SITE + '/meets/', SITE + '/car-meets/this-weekend/'].concat(hubs.filter(h => h.index).map(h => SITE + h.path)) : [];
  const urlList = [...new Set(fresh.concat(daily))].slice(0, 500);
  if (urlList.length) await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: 'petrolmeets.com', key: INDEXNOW_KEY, keyLocation: SITE + '/' + INDEXNOW_KEY + '.txt', urlList }) })
    .then(r => console.log('indexnow', r.status, urlList.length)).catch(e => console.warn('indexnow failed', String(e)));
}
console.log('site build done');
