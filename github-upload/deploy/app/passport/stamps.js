// PetrolMeets passport stamp art, shared with the app's You page (copied from /app/passport/; keep in step with it).
(function () {
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // ---------- passport stamps (rubber-stamp art, 120×120) ----------
  var ICON = {
    first_gear: '<path d="M5 3v18 M5 12h14 M19 3v9 M12 3v18"/><circle cx="5" cy="3" r="2.2" fill="currentColor"/>',
    night_owl: '<path d="M15.5 3.5A8.5 8.5 0 1 0 20.5 17 7 7 0 0 1 15.5 3.5z"/><path d="M19 4.5l.6 1.2 1.3.2-.9 1 .2 1.3-1.2-.6-1.2.6.2-1.3-.9-1 1.3-.2z" fill="currentColor"/>',
    early_riser: '<path d="M3 18h18 M6.5 18a5.5 5.5 0 0 1 11 0 M12 6v3 M4.8 10.3l2.1 2.1 M19.2 10.3l-2.1 2.1 M7 21h10"/>',
    cars_coffee: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M16 10.5h2.2a2.3 2.3 0 0 1 0 4.6H16 M8 2.5c0 2 2 2 2 4 M12 2.5c0 2 2 2 2 4 M3 22h14"/>',
    sunday_service: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18 M8 3v4 M16 3v4"/><text x="12" y="18.6" text-anchor="middle" font-size="7.2" font-weight="900" font-family="Archivo" fill="currentColor" stroke="none">SUN</text>',
    regular: '<path d="M17 2l3 3-3 3 M4 11V9a4 4 0 0 1 4-4h12 M7 22l-3-3 3-3 M20 13v2a4 4 0 0 1-4 4H4"/>',
    full_garage: '<path d="M2.5 10.5L12 4l9.5 6.5V21h-19z M6.5 21v-7h11v7 M6.5 16.5h11 M6.5 19h11"/>',
    shutterbug: '<path d="M3 8h3.5l2-3h7l2 3H21v12H3z"/><circle cx="12" cy="13.5" r="3.8"/>',
    meet_regular: '<path d="M12 22s7-6.6 7-12a7 7 0 0 0-14 0c0 5.4 7 12 7 12z"/><text x="12" y="13.2" text-anchor="middle" font-size="7.6" font-weight="900" font-family="Archivo" fill="currentColor" stroke="none">10</text>',
    scene_hopper: '<path d="M5 13s3.5-3.3 3.5-6a3.5 3.5 0 0 0-7 0c0 2.7 3.5 6 3.5 6z M19 13s3.5-3.3 3.5-6a3.5 3.5 0 0 0-7 0c0 2.7 3.5 6 3.5 6z M12 22s3.5-3.3 3.5-6a3.5 3.5 0 0 0-7 0c0 2.7 3.5 6 3.5 6z"/>',
    city_hopper: '<path d="M2 21h20 M3.5 21V11h4v10 M7.5 21V4h6v17 M13.5 21v-8h4v8 M17.5 21V8h3.5v13 M9.5 7.5h2 M9.5 11h2 M9.5 14.5h2"/>',
    road_tripper: '<path d="M7 22L10.5 2 M17 22L13.5 2 M12 5v2.2 M12 10v3 M12 16.5v4"/>',
    all_weather: '<path d="M7 15.5a4.5 4.5 0 0 1 .4-9 5.8 5.8 0 0 1 11 1.6 3.7 3.7 0 0 1-.6 7.4z M8 18.5l-1.2 3 M12.5 18.5l-1.2 3 M17 18.5l-1.2 3"/>',
    better_together: '<circle cx="12" cy="7" r="3"/><circle cx="5" cy="9.5" r="2.4"/><circle cx="19" cy="9.5" r="2.4"/><path d="M6.5 21v-2.5a5.5 5.5 0 0 1 11 0V21 M1.5 19v-1.5a3.5 3.5 0 0 1 4-3.5 M22.5 19v-1.5a3.5 3.5 0 0 0-4-3.5"/>',
    convoy_captain: '<path d="M2 9l5 5-5 5 M9 9l5 5-5 5 M16 9l5 5-5 5"/><path d="M12 1.8l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z" fill="currentColor"/>',
    peoples_choice: '<path d="M7.5 3.5h9v5.5a4.5 4.5 0 0 1-9 0z M7.5 5.5H4.5a3 3 0 0 0 3.2 4.2 M16.5 5.5h3a3 3 0 0 1-3.2 4.2 M12 13.5v3.5 M8 21h8 M9.5 17h5v4h-5z"/>',
    season_podium: '<path d="M2 21h20 M8.5 21V11h7v10 M2.5 21v-6.5h6 M15.5 21v-4.5h6"/><path d="M12 2.6l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z" fill="currentColor"/>',
    century_club: '<text x="12" y="16.5" text-anchor="middle" font-size="12.5" font-weight="900" font-style="italic" font-family="Archivo" fill="currentColor" stroke="none">100</text><path d="M2.5 19.5h19 M2.5 4.5h19"/>',
    founding_driver: '<rect x="9.2" y="0" width="5.6" height="2.8" rx=".7" fill="currentColor"/><path d="M12 2.8V35 M12 3.2C11 14 7.2 26 1.8 35 M12 3.2C11.5 15 9.6 26 6.9 35 M12 3.2C13 14 16.8 26 22.2 35 M12 3.2C12.5 15 14.4 26 17.1 35 M.5 35h23"/><path d="M21.4 3.2l.6 1.3 1.4.2-1 1 .2 1.4-1.2-.7-1.2.7.2-1.4-1-1 1.4-.2z" fill="currentColor" stroke="none"/>',
    season: '<path d="M12 2v20 M3.3 7l17.4 10 M3.3 17L20.7 7 M12 2l-2.5 2.5 M12 2l2.5 2.5 M12 22l-2.5-2.5 M12 22l2.5-2.5 M3.3 7l.9 3.4 M3.3 7l3.4-.9 M20.7 17l-.9-3.4 M20.7 17l-3.4.9 M3.3 17l3.4.9 M3.3 17l.9-3.4 M20.7 7l-3.4-.9 M20.7 7l-.9 3.4"/>'
  };
  var BONUS = { common: 50, uncommon: 100, rare: 200, epic: 300, legendary: 500 };
  function bonusOf(s) { return s && !s.season ? (BONUS[s.rarity] || 0) : 0; }
  var RCOL = { common: '#C9D3DA', uncommon: '#22E4FE', rare: '#FE7A2F', epic: '#B892FF', legendary: '#FFC93C' };
  function poly(n, r1, r2, rot) { var p = [], i, a, r; for (i = 0; i < n * (r2 ? 2 : 1); i++) { r = r2 && i % 2 ? r2 : r1; a = (i / (n * (r2 ? 2 : 1))) * Math.PI * 2 + (rot || 0); p.push((60 + Math.cos(a) * r).toFixed(1) + ',' + (60 + Math.sin(a) * r).toFixed(1)); } return p.join(' '); }
  function scallop() { var d = '', i, n = 22, a0, a1, r = 53; for (i = 0; i < n; i++) { a0 = i / n * Math.PI * 2; a1 = (i + 1) / n * Math.PI * 2;
      var x0 = 60 + Math.cos(a0) * r, y0 = 60 + Math.sin(a0) * r, x1 = 60 + Math.cos(a1) * r, y1 = 60 + Math.sin(a1) * r;
      d += (i ? ' ' : 'M' + x0.toFixed(1) + ' ' + y0.toFixed(1)) + ' A7.8 7.8 0 0 1 ' + x1.toFixed(1) + ' ' + y1.toFixed(1); } return d + ' Z'; }
  // Founder's Stamp: Wes's passport-stamp art (PetrolMeets Founder · Austin, Texas · the tower and Texas flag) on its own paper, with the legendary rays
  function founderArt(id, flat) {
    var rays = flat ? '' : '<g class="rays" opacity=".35">' + Array.apply(null, Array(16)).map(function (_, i) { return '<path d="M60 60 L58 -6 L62 -6 Z" fill="#FFC93C" transform="rotate(' + (i / 16 * 360) + ' 60 60)"/>'; }).join('') + '</g>';
    return '<svg viewBox="0 0 120 120" aria-hidden="true">' + rays
      + '<image href="/app/passport/founder.webp?v=3" x="4" y="4" width="112" height="112"/></svg>';
  }
  var uid = 0, pre = 'ms' + Math.random().toString(36).slice(2, 6);
  function stampArt(s, opts) {
    if (s.key === 'founding_driver') return founderArt(pre + (++uid), opts && opts.flat);
    var col = RCOL[s.rarity] || RCOL.common, id = pre + (++uid), name = String(s.name || '').toUpperCase().replace(/’/g, "'");
    var fs = Math.min(11.5, 112 / Math.max(6, name.length * 0.8)), shape;
    if (s.rarity === 'uncommon') shape = '<path d="' + scallop() + '" fill="none" stroke="currentColor" stroke-width="3.5"/>';
    else if (s.rarity === 'rare') shape = '<polygon points="' + poly(8, 56, 0, Math.PI / 8) + '" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>';
    else if (s.rarity === 'epic') shape = '<polygon points="' + poly(12, 57, 51, 0) + '" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/>';
    else if (s.rarity === 'legendary') shape = '<polygon points="' + poly(20, 58, 51, 0) + '" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>';
    else shape = '<circle cx="60" cy="60" r="54" fill="none" stroke="currentColor" stroke-width="4.5"/>';
    var under = s.rarity === 'legendary' ? '<polygon points="' + poly(20, 58, 51, 0) + '" fill="#1D1F25"/>' : '';
    var rays = s.rarity === 'legendary' && !(opts && opts.flat) ? '<g class="rays" opacity=".35">' + Array.apply(null, Array(16)).map(function (_, i) { var a = i / 16 * 360; return '<path d="M60 60 L58 -6 L62 -6 Z" fill="' + col + '" transform="rotate(' + a + ' 60 60)"/>'; }).join('') + '</g>' : '';
    var bottom = s.season ? String(s.info || '').split('.')[0].replace('Season ', 'SEASON ').toUpperCase() : s.key === 'founding_driver' ? 'AUSTIN, TX · EST. 2026' : '★ PETROLMEETS ★';
    return '<svg viewBox="0 0 120 120" aria-hidden="true" style="color:' + col + '">' + rays
      + '<defs><path id="' + id + 't" d="M22 60 A38 38 0 0 1 98 60"/><path id="' + id + 'b" d="M11 60 A49 49 0 0 0 109 60"/></defs>'
      + under + '<g>' + shape
      + '<circle cx="60" cy="60" r="48" fill="none" stroke="currentColor" stroke-width="1.6"/>'
      + '<circle cx="60" cy="60" r="31" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2.5"/>'
      + '<text font-family="Archivo" font-weight="900" font-size="' + fs.toFixed(1) + '" letter-spacing="1.2" fill="currentColor"><textPath href="#' + id + 't" startOffset="50%" text-anchor="middle">' + esc(name) + '</textPath></text>'
      + '<text font-family="Archivo" font-weight="800" font-size="8" letter-spacing="1.6" fill="currentColor" dy="-2"><textPath href="#' + id + 'b" startOffset="50%" text-anchor="middle">' + esc(bottom) + '</textPath></text>'
      + '<path d="M16 60l2 1.4-.8-2.3 2-1.4h-2.4L16 55.4l-.8 2.3h-2.4l2 1.4-.8 2.3z M104 60l2 1.4-.8-2.3 2-1.4h-2.4l-.8-2.3-.8 2.3h-2.4l2 1.4-.8 2.3z" fill="currentColor" transform="translate(0 1)"/>'
      + (s.key === 'founding_driver' ? '<g transform="translate(41.4 32) scale(1.55)" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' : '<g transform="translate(43.2 43.2) scale(1.4)" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">') + (ICON[s.season ? 'season' : s.key] || ICON.first_gear) + '</g>'
      + '</g></svg>';
  }  window.PMStamps = { art: function (s, opts) { return stampArt(s || {}, opts || {}); } };
})();
