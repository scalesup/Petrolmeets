// PetrolMeets · the site header and page-change rules shared by every public page (Dec 18).
// Used by build.mjs (meet, list, magazine, advertise and policy pages) and unbundle.mjs (homepage, Terms, Privacy,
// Guidelines), so the menu, the weekly/app button and the page transitions are the same everywhere.
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const NAV = [['/meets/', 'Meets', 'meets'], ['/news/', 'Magazine', 'mag'], ['/promoters/', 'Promoters', 'promoters'], ['/plan/', 'Plan a drive', 'plan']];

// Same look as the homepage header: glass bar, 4 links and the weekly/app button on computers, a Menu button on phones.
export const HDR_CSS = `.hd{position:sticky;top:0;z-index:20;padding:clamp(8px,2vw,12px) clamp(10px,2.5vw,16px) 0;view-transition-name:pm-hd}
.hd .bar{max-width:1320px;margin:0 auto;border-radius:16px;background:var(--glass);backdrop-filter:blur(16px) saturate(1.3);-webkit-backdrop-filter:blur(16px) saturate(1.3);box-shadow:0 1px 0 var(--hi) inset,2px 3px 0 rgba(60,50,56,.05),6px 14px 30px -12px rgba(60,50,56,.28);overflow:hidden}
.hd .row1{padding:0 clamp(8px,2vw,18px) 0 clamp(12px,2vw,18px);min-height:clamp(58px,8vw,64px);display:flex;align-items:center;gap:clamp(16px,3vw,36px)}
.logo{flex:none;display:flex;align-items:center;gap:10px;color:var(--ink)}.logo:hover{color:var(--ink)}.logo img{height:40px;width:auto;filter:drop-shadow(1px 2px 2px rgba(60,50,56,.18))}.logo .wm{display:flex;align-items:baseline;gap:4px;white-space:nowrap}
.logo .p{font-family:Yellowtail,cursive;font-size:25px;line-height:1;color:#FE5807}.logo .m{font-weight:900;font-style:italic;font-stretch:125%;font-size:14px;letter-spacing:.02em;color:#22E4FE;text-shadow:1px 1px 0 #0B6878}
.hd .nv{display:flex;gap:clamp(16px,2.4vw,28px);flex:1;min-width:0;white-space:nowrap}.hd .nv a{display:flex;align-items:center;min-height:44px;font-size:16px;font-weight:500;color:var(--mute)}.hd .nv a:hover{color:var(--ink)}.hd .nv a.on{color:var(--ink);font-weight:600}
.hd .cta{flex:none;white-space:nowrap;height:44px;padding:0 18px;display:flex;align-items:center;border-radius:10px;background:var(--card);color:var(--ink);font-size:16px;font-weight:700;box-shadow:0 0 0 1px var(--line),0 1px 0 var(--hi) inset;transition:transform .18s ease}.hd .cta:hover{transform:translateY(-1px);color:var(--ink)}
.hd .mb{display:none;margin-left:auto;flex:none;height:44px;padding:0 14px;align-items:center;gap:10px;border:none;border-radius:11px;background:var(--card);color:var(--ink);font:700 16px/1 Archivo,system-ui,sans-serif;cursor:pointer;box-shadow:0 1px 0 var(--hi) inset,0 -2px 0 rgba(60,50,56,.08) inset,2px 5px 12px -6px rgba(60,50,56,.4)}.hd .mb[aria-expanded=true]{background:var(--track)}
.hd .mb .ic{display:grid;gap:4px;width:18px}.hd .mb .ic i{height:2.5px;background:var(--ink);transform:skewX(-24deg)}.hd .mb .ic i+i{width:70%;justify-self:end;background:var(--orange)}
.hd a{text-decoration:none}.hd .mn{display:none;padding:4px 16px 16px;border-top:1px solid var(--line)}.hd .mn.open{display:grid}.hd .mn a{min-height:54px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);font-size:24px;font-weight:900;font-style:italic;font-stretch:120%;letter-spacing:-.01em;color:var(--ink)}.hd .mn a:after{content:"";width:16px;height:5px;background:var(--orange);transform:skewX(-24deg)}
.hd .mn a.mcta{margin-top:12px;height:52px;min-height:0;justify-content:center;border:0;border-radius:12px;background:#22E4FE;color:#15161A;font-size:16px;font-weight:700;font-style:normal;font-stretch:100%;box-shadow:0 1px 0 rgba(255,255,255,.7) inset,0 -3px 0 rgba(0,120,140,.25) inset}.hd .mn a.mcta:after{display:none}
@media (max-width:760px){.hd .nv,.hd .cta{display:none}.hd .mb{display:flex}.logo .p{font-size:22px}.logo img{height:34px}}
`;

// Light-look colors for pages that don't define the site's color variables (the bundled policy pages).
export const HDR_VARS = ':root{--glass:rgba(250,249,250,.88);--hi:#fff;--card:#FAF9FA;--line:rgba(21,22,26,.07);--track:#E4E0E3;--ink:#15161A;--mute:#5E5A5E;--orange:#FE5807;--cyan:#22E4FE}';

export const header = (on = '', cta = { href: '/#newsletter', label: 'Get the weekly' }) =>
  `<header class="hd"><div class="bar"><div class="row1"><a class="logo" href="/" aria-label="PetrolMeets home"><img src="/assets/pm-emblem.png" alt=""><span class="wm"><span class="p">Petrol</span><span class="m">MEETS</span></span></a>`
  + `<nav class="nv" aria-label="Main">${NAV.map(([u, t, k]) => `<a href="${u}"${k && on === k ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`
  + `<a class="cta" href="${esc(cta.href)}">${esc(cta.label)}</a><button type="button" class="mb" aria-expanded="false" aria-controls="pm-menu"><span class="ml">Menu</span><span class="ic" aria-hidden="true"><i></i><i></i></span></button></div>`
  + `<nav class="mn" id="pm-menu" aria-label="Menu">${NAV.map(([u, t]) => `<a href="${u}">${t}</a>`).join('')}<a class="mcta" href="${esc(cta.href)}">${esc(cta.label)} →</a></nav></div></header>`;

// Menu open/close: one listener on the page, so it also works on pages that draw themselves after load.
export const MENU_JS = "<script>(function(){function set(o){var b=document.querySelector('.hd .mb'),n=document.getElementById('pm-menu');if(!b||!n)return;n.classList.toggle('open',o);b.setAttribute('aria-expanded',String(o));var l=b.querySelector('.ml');if(l)l.textContent=o?'Close':'Menu'}document.addEventListener('click',function(e){var t=e.target;if(!t.closest)return;if(t.closest('.hd .mb')){var n=document.getElementById('pm-menu');set(!!(n&&!n.classList.contains('open')));return}if(t.closest('#pm-menu a'))set(false)});document.addEventListener('keydown',function(e){var n=document.getElementById('pm-menu');if(e.key==='Escape'&&n&&n.classList.contains('open')){set(false);var b=document.querySelector('.hd .mb');if(b)b.focus()}});matchMedia('(min-width:761px)').addEventListener('change',function(m){if(m.matches)set(false)})})();</script>";

// Smooth page changes between site pages: the page cross-fades and rises a few pixels while the header stays put.
// Off for anyone who asks their device for less motion.
export const VT_CSS = `@view-transition{navigation:auto}::view-transition-old(root){animation:pm-out .18s ease both}::view-transition-new(root){animation:pm-in .26s cubic-bezier(.2,.8,.2,1) both}::view-transition-group(pm-hd){animation:none}@keyframes pm-out{to{opacity:0}}@keyframes pm-in{from{opacity:0;transform:translateY(8px)}}@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}ul.list a,.tile,.hd .cta{transition:none}}`;

// Links are fetched when you point at them or start a tap, so the next page is usually ready when you get there.
// Not for the app, admin, directions, account or file links.
export const SPEC = `<script type="speculationrules">{"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":["/app/*","/admin/*","/go/*","/garage/*","/my-ride/*","/plan/*","/cal/*","/*.ics","/rss.xml"]}}]},"eagerness":"moderate"}]}</script>`;
