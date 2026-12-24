// PetrolMeets "My Ride" avatar system: one 2D side-view style for every car, with paint and parts as color layers.
// Same builders feed the profile editor, map markers, friends on the map and the navigation puck.
(function () {
  const PAINTS = [
    ['Black', '#16171a'], ['White', '#f2f2ef'], ['Silver', '#b9bdc3'], ['Gray', '#6d7178'], ['Red', '#c8202a'],
    ['Orange', '#f06a1f'], ['Yellow', '#f4c21b'], ['Green', '#2f7d4a'], ['Teal', '#138a8a'], ['Light Blue', '#6fb3e6'],
    ['Blue', '#1f4fbf'], ['Purple', '#6a3cb0'], ['Pink', '#e46ba8'], ['Brown', '#6b4430'], ['Beige', '#cdbb98']
  ].map(([name, hex]) => ({ name, hex }));
  const WHEEL_COLORS = [['Silver', '#c9ccd1'], ['Gunmetal', '#5b6068'], ['Black', '#1d1f23'], ['Bronze', '#a8763e'], ['Gold', '#c9a24a'], ['White', '#f2f2ee']].map(([name, hex]) => ({ name, hex }));
  const TINTS = [['Light', '#9db4c6'], ['Medium', '#4b5f70'], ['Limo', '#141920']].map(([name, hex]) => ({ name, hex }));
  const CALIPERS = [['Red', '#d8322a'], ['Yellow', '#f2c230'], ['Blue', '#2f6fd8'], ['Orange', '#ff6a3d'], ['Green', '#3fa34d'], ['Black', '#1d1f23']].map(([name, hex]) => ({ name, hex }));
  const ACCENTS = [['Gloss black', '#141518'], ['Carbon', '#2c2f35'], ['Body color', 'body'], ['White', '#f2f2ef'], ['Red', '#c8202a'], ['Orange', '#ff6a3d']].map(([name, hex]) => ({ name, hex }));
  // Dec 15: drawn rim designs for the car photos (white art in /assets/rims/, tinted with the wheel color)
  const RIMS = [['r1','Split Twist'],['r2','Ten Spoke'],['r3','Sweep'],['r4','Window'],['r5','Starburst'],['r6','Twin Five'],['r7','Petal'],['r8','Triple Five'],
    ['r9','Star Five'],['r10','Lattice'],['r11','Teardrop'],['r12','Turbine'],['r13','Hook'],['r14','Twin Ten'],['r15','Tri Arc'],['r16','Fine Spoke']].map(([id, name]) => ({ id, name }));
  const RIM_IDS = Object.fromEntries(RIMS.map(r => [r.id, r]));
  const WHEEL_STYLES = [{ id: 'five', name: '5-spoke', n: 5, w: 3 }, { id: 'mesh', name: 'Mesh', n: 10, w: 1.3 }, { id: 'six', name: '6-spoke', n: 6, w: 3.6 }, { id: 'dish', name: 'Dish', n: 0 }];

  const KINDS = {
    hatch: { name: 'Hot Hatch', blurb: 'Short, tall tail, big wing', x0: 22, x1: 220, by: 74, wy: 70, ar: 19, tr: 15.5, wheels: [62, 176], hi: [42, 6], lo: 58, refl: 110,
      top: 'M26 74 L24 60 Q22 46 30 41 L44 30 Q50 24 62 23 L124 21 Q134 21 142 27 L162 39 Q190 42 206 47 Q216 51 218 60 L218 74',
      glass: 'M50 31 Q55 27 64 27 L122 25.5 Q130 25.5 136 30 L151 40.5 L54 41.5 Z', pillars: [[100, 25.5, 98, 41.5], [70, 27, 72, 41.5]],
      accent: 'M22 25 L54 23 L55 27 L23 29 Z M36 28 L39 28 L40 37 L37 38 Z M84 72 L154 72 L152 75.5 L86 75.5 Z M196 73 L219 72 L219 75 L198 76 Z',
      head: 'M200 46 L214 50 L215 54 L204 52 Z', tail: 'M23 47 L31 44 L31 51 L23 53 Z', stripe: 'M20 52 L220 55 L220 58 L20 55 Z' },
    pony: { name: 'Pony Coupe', blurb: 'Long hood, fastback roof', x0: 20, x1: 222, by: 74, wy: 70, ar: 19.5, tr: 16, wheels: [66, 176], hi: [43, 5], lo: 58, refl: 112,
      top: 'M24 74 L22 58 Q22 47 30 45 L46 43 Q72 26 98 24 L118 24 Q128 24 136 30 L150 40 L200 43 Q214 45 219 54 L220 74',
      glass: 'M60 41 Q78 30 98 28 L116 28 Q124 28 130 33 L140 40.5 Z', pillars: [[108, 28, 107, 41]],
      accent: 'M23 46 L42 43.5 L42 41 L25 42.5 Z M88 72 L154 72 L152 75 L90 75 Z M198 72 L222 71 L222 75 L198 76 Z',
      head: 'M204 45 L218 50 L218 54 L208 51 Z', tail: 'M22 49 L29 47 L29 54 L22 55 Z', stripe: 'M20 50 L222 50 L222 53 L20 53 Z' },
    rear: { name: 'Rear-Engine Coupe', blurb: 'Round roof that runs to the tail', x0: 26, x1: 216, by: 74, wy: 70, ar: 19, tr: 15.5, wheels: [68, 168], hi: [42, 6], lo: 58, refl: 100,
      top: 'M30 74 L28 60 Q26 49 36 44 Q60 22 104 20 Q122 20 134 30 L148 40 Q168 40 186 42 Q206 44 212 52 L214 74',
      glass: 'M58 37 Q78 25 104 24 Q117 24 125 30 L137 40 L62 41 Z', pillars: [[96, 24, 95, 41]],
      accent: 'M30 45 Q34 38 50 39 L48 43 L32 47 Z M90 72 L148 72 L146 75 L92 75 Z',
      head: 'M197 47.5 a7 4.2 0 1 0 14 0 a7 4.2 0 1 0 -14 0 Z', tail: 'M28 50 L38 46 L38 50 L28 54 Z', stripe: 'M20 56 L220 56 L220 59 L20 59 Z' },
    mid: { name: 'Mid-Engine', blurb: 'Cab forward, wedge nose', x0: 16, x1: 224, by: 74, wy: 70, ar: 19.5, tr: 16, wheels: [64, 178], hi: [46, 5], lo: 60, refl: 118,
      top: 'M20 74 L18 54 Q18 46 26 44 L64 39 Q84 29 104 27 L124 26.5 Q134 26.5 140 32 L156 46 Q196 51 212 56 Q221 59 222 65 L222 74',
      glass: 'M88 33 Q97 30 106 30 L124 30 Q131 30 136 34.5 L148 44.5 L96 44 Z', pillars: [],
      detail: 'M92 50 L134 49 L122 63 L98 63 Z',
      accent: 'M16 41 L42 38.5 L42 41 L18 44 Z M90 72 L156 72 L154 75 L92 75 Z M196 72 L224 70 L224 74 L198 76 Z',
      head: 'M204 53 L220 58 L220 61 L208 57 Z', tail: 'M18 47 L26 45.5 L26 48.5 L18 50 Z', stripe: 'M16 52 L224 60 L224 63 L16 55 Z' },
    truck: { name: 'Midsize Pickup', blurb: 'Crew cab, short bed, lifted', x0: 14, x1: 226, by: 70, wy: 66, ar: 21, tr: 18, wheels: [60, 182], hi: [34, 5], lo: 52, refl: 140, flares: true,
      top: 'M18 70 L16 36 Q16 34 18 34 L100 34 L104 14 Q106 10 112 10 L150 10 Q158 10 162 16 L174 30 L210 32 Q220 34 222 42 L224 70',
      glass: 'M110 14.5 L150 14.5 Q155 14.5 158 18.5 L168 30 L107 30 Z', pillars: [[134, 14.5, 134, 30]],
      seams: 'M100 34 L100 62',
      accent: 'M13 59 L24 59 L24 70 L13 70 Z M214 57 L227 57 L227 70 L214 70 Z',
      head: 'M212 35 L222 39 L222 45 L212 42 Z', tail: 'M16 38 L22 38 L22 52 L16 52 Z', stripe: 'M14 46 L226 46 L226 50 L14 50 Z', topView: 'truck' },
    sedan: { name: 'Sedan', x0: 18, x1: 222, by: 74, wy: 69, ar: 19, tr: 15.5, wheels: [62, 180], hi: [44, 5], lo: 58, refl: 118,
      top: 'M22 74 L20 58 Q20 48 28 46 L56 44 Q72 28 92 25 L134 24 Q144 24 152 30 L168 41 Q198 43 212 47 Q220 50 221 60 L221 74',
      glass: 'M62 42 Q76 30 94 28.5 L132 28 Q140 28 146 32 L158 41.5 Z', pillars: [[112, 28, 111, 42]],
      accent: 'M22 46 L40 44.5 L40 43 L24 44 Z M86 72 L158 72 L156 75 L88 75 Z',
      head: 'M204 46 L217 50 L218 54 L207 52 Z', tail: 'M20 49 L28 47 L28 53 L20 55 Z', stripe: 'M18 52 L222 52 L222 55 L18 55 Z' },
    hatchback: { name: 'Hatchback', x0: 22, x1: 220, by: 74, wy: 70, ar: 19, tr: 15.5, wheels: [62, 176], hi: [42, 6], lo: 58, refl: 110,
      top: 'M26 74 L24 60 Q22 46 30 41 L44 30 Q50 24 62 23 L124 21 Q134 21 142 27 L162 39 Q190 42 206 47 Q216 51 218 60 L218 74',
      glass: 'M50 31 Q55 27 64 27 L122 25.5 Q130 25.5 136 30 L151 40.5 L54 41.5 Z', pillars: [[100, 25.5, 98, 41.5], [70, 27, 72, 41.5]],
      accent: 'M28 40 L46 29 L50 29 L32 41 Z M84 72 L154 72 L152 75.5 L86 75.5 Z',
      head: 'M200 46 L214 50 L215 54 L204 52 Z', tail: 'M23 47 L31 44 L31 51 L23 53 Z', stripe: 'M20 52 L220 55 L220 58 L20 55 Z' },
    wagon: { name: 'Wagon', x0: 18, x1: 222, by: 74, wy: 69.5, ar: 19, tr: 15.5, wheels: [62, 180], hi: [44, 5], lo: 58, refl: 112,
      top: 'M22 74 L20 56 Q20 42 26 36 L34 26 Q38 22 48 22 L134 21 Q144 21 152 27 L168 41 Q198 43 212 47 Q220 50 221 60 L221 74',
      glass: 'M30 38 L38 28 Q41 25.5 50 25.5 L132 25 Q140 25 146 29.5 L158 41.5 L30 42 Z', pillars: [[60, 25.5, 60, 42], [104, 25, 104, 42]],
      accent: 'M44 19.5 L132 19 L132 21 L44 21.5 Z M86 72 L158 72 L156 75 L88 75 Z',
      head: 'M204 46 L217 50 L218 54 L207 52 Z', tail: 'M20 42 L26 40 L26 50 L20 52 Z', stripe: 'M18 52 L222 52 L222 55 L18 55 Z' },
    micro: { name: 'Micro', x0: 48, x1: 192, by: 74, wy: 70, ar: 17, tr: 14.5, wheels: [78, 162], hi: [44, 5], lo: 60, refl: 100,
      top: 'M54 74 L52 40 Q52 22 70 18 L120 16 Q132 16 140 24 L166 44 Q184 48 188 58 L188 74',
      glass: 'M60 40 Q60 26 72 23 L118 21 Q128 21 134 27 L154 43 L60 43 Z', pillars: [[100, 21, 100, 43]],
      accent: 'M96 71 L144 71 L142 74.5 L98 74.5 Z',
      head: 'M178 48 L187 54 L187 58 L180 55 Z', tail: 'M52 46 L57 46 L57 56 L52 56 Z', stripe: 'M50 50 L190 50 L190 53 L50 53 Z' },
    crossover: { name: 'Crossover', x0: 18, x1: 222, by: 72, wy: 67, ar: 19.5, tr: 17, wheels: [60, 180], hi: [36, 5], lo: 54, refl: 120, flares: true, flareR: 22,
      top: 'M22 72 L20 40 Q20 30 30 26 L48 20 Q56 17 70 17 L136 16 Q146 16 154 22 L172 36 Q200 39 214 44 Q221 47 222 56 L222 72',
      glass: 'M34 34 L46 23 Q54 20.5 70 20.5 L134 20 Q142 20 148 24.5 L163 36 L32 37 Z', pillars: [[76, 20.5, 76, 37], [118, 20, 118, 37]],
      accent: 'M60 14 L140 13.5 L140 16 L60 16.5 Z',
      head: 'M204 43 L218 48 L219 52 L207 50 Z', tail: 'M20 38 L26 36 L26 46 L20 47 Z', stripe: 'M18 46 L222 46 L222 49 L18 49 Z', topView: 'boxy' },
    suv: { name: 'SUV', x0: 14, x1: 226, by: 70, wy: 65, ar: 21, tr: 19, wheels: [58, 184], hi: [34, 5], lo: 52, refl: 120,
      top: 'M18 70 L16 26 Q16 14 28 12 L144 11 Q152 11 158 16 L176 32 L212 35 Q222 37 224 46 L224 70',
      glass: 'M24 28 Q24 16 32 15.5 L142 15 Q149 15 154 19.5 L168 32 L24 32.5 Z', pillars: [[60, 15.5, 60, 32.5], [100, 15, 100, 32.5], [136, 15, 138, 32]],
      accent: 'M40 9 L140 8.5 L140 11 L40 11.5 Z M84 70 L156 70 L154 73 L86 73 Z M12 60 L20 60 L20 68 L12 68 Z M218 58 L228 58 L228 66 L218 66 Z',
      head: 'M210 36 L222 40 L223 46 L212 43 Z', tail: 'M16 30 L21 30 L21 44 L16 44 Z', stripe: 'M14 44 L226 44 L226 48 L14 48 Z', topView: 'boxy' },
    offroad: { name: 'Off-Roader', x0: 0, x1: 228, by: 66, wy: 64, ar: 22, tr: 20, wheels: [58, 184], hi: [20, 5], lo: 50, refl: 90, flares: true, flareR: 25, spare: [11, 44, 12],
      top: 'M18 66 L16 22 Q16 18 20 18 L144 18 L154 38 L218 40 Q222 40 222 44 L223 66',
      glass: 'M26 22 L60 22 L60 36 L26 36 Z M66 22 L104 22 L104 36 L66 36 Z M110 22 L142 22 L149 36 L110 36 Z', pillars: [],
      seams: 'M106 22 L106 64 M16 40 L222 40',
      accent: 'M212 56 L229 56 L229 64 L212 64 Z M12 56 L22 56 L22 64 L12 64 Z M82 62 L158 62 L158 66 L82 66 Z',
      head: 'M217 42 L223 42 L223 49 L217 49 Z', tail: 'M16 26 L20 26 L20 38 L16 38 Z', stripe: 'M14 44 L226 44 L226 48 L14 48 Z', topView: 'boxy' },
    bus: { name: 'Classic Van', blurb: 'Two-tone with the stripe on', x0: 24, x1: 218, by: 72, wy: 69, ar: 18, tr: 15, wheels: [64, 176], hi: [14, 5], lo: 56, refl: 120,
      top: 'M30 72 L28 28 Q28 12 46 12 L192 12 Q208 12 211 26 L214 52 Q214 58 211 60 L212 72',
      glass: 'M40 20 L72 20 L72 36 L40 36 Z M78 20 L110 20 L110 36 L78 36 Z M116 20 L148 20 L148 36 L116 36 Z M156 20 L186 20 L186 38 L156 38 Z M192 20 Q203 20 206 28 L208 38 L192 38 Z', pillars: [],
      seams: 'M28 42 L213 42 M150 42 L150 66 M112 42 L112 66',
      accent: 'M22 64 L32 64 L32 68 L22 68 Z M208 62 L220 62 L220 66 L208 66 Z M40 50 L60 50 L60 52 L40 52 Z',
      head: 'M207 48 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0 Z', tail: 'M28 46 L32 46 L32 54 L28 54 Z', stripe: 'M0 0 L240 0 L240 42 L0 42 Z', topView: 'boxy' },
    muscle: { name: 'Classic Muscle', x0: 10, x1: 230, by: 74, wy: 70, ar: 19, tr: 15, wheels: [60, 184], hi: [44, 5], lo: 58, refl: 116,
      top: 'M14 74 L12 54 Q12 46 20 45 L66 43 Q84 30 104 28 L134 28 Q142 28 148 33 L160 42 L220 44 Q228 45 228 52 L228 74',
      glass: 'M72 42 Q86 32 104 31.5 L132 31.5 Q138 31.5 143 35 L152 42 Z', pillars: [[120, 31.5, 120, 42]],
      accent: 'M9 56 L18 56 L18 62 L9 62 Z M222 56 L231 56 L231 62 L222 62 Z M172 42.6 L196 43.4 L194 40.4 L176 40 Z',
      head: 'M222 46 L228 47 L228 52 L222 52 Z', tail: 'M12 47 L20 46 L20 52 L12 53 Z', stripe: 'M12 49 L228 49 L228 52 L12 52 Z' },
    convertible: { name: 'Convertible', blurb: 'Long hood, top down', x0: 18, x1: 224, by: 74, wy: 70, ar: 19, tr: 15.5, wheels: [62, 176], hi: [45, 4], lo: 58, refl: 140, topView: 'open',
      top: 'M24 74 L22 58 Q22 48 30 46 L140 43 Q186 44 206 48 Q218 51 220 60 L220 74',
      glass: 'M134 43 L151 28 L155 28.5 L143 43 Z', pillars: [],
      detail: 'M84 43.5 Q84 33 92 33 Q100 33 100 43.5 Z M104 43.5 Q104 35 111 35 Q118 35 118 43.5 Z',
      accent: 'M24 47 L44 45 L44 43 L26 44.5 Z M86 72 L150 72 L148 75 L88 75 Z M198 72 L221 71 L221 75 L198 76 Z',
      head: 'M200 47 L215 52 L216 55 L204 52 Z', tail: 'M22 50 L30 48 L30 54 L22 56 Z', stripe: 'M20 52 L222 54 L222 57 L20 55 Z' },
    roadster: { name: 'Roadster', blurb: 'Engine behind the seats', x0: 18, x1: 220, by: 74, wy: 70, ar: 19, tr: 15.5, wheels: [64, 172], hi: [46, 4], lo: 59, refl: 150, topView: 'open',
      top: 'M24 74 L22 56 Q22 46 32 45 L66 42 Q96 32 114 34 Q121 35 122 43 L140 44 Q170 46 196 50 Q212 53 215 60 L216 74',
      glass: 'M138 44 L152 31 L156 31.5 L147 44.5 Z', pillars: [],
      detail: 'M124 44 Q124 36 130 36 Q136 36 137 44 Z M92 52 L120 51 L114 60 L96 60 Z',
      accent: 'M22 46 L40 44 L40 42 L24 43 Z M88 72 L150 72 L148 75 L90 75 Z',
      head: 'M196 50 L212 55 L213 58 L200 55 Z', tail: 'M22 49 L30 47.5 L30 52 L22 54 Z', stripe: 'M18 53 L220 57 L220 60 L18 56 Z' },
    f1: { name: 'Formula', blurb: 'Open wheels, big wings', full: true, x0: 2, x1: 238, by: 84, wy: 65, ar: 19, tr: 19, wheels: [44, 192], hi: [40, 4], lo: 54, refl: 999, topView: 'mid',
      top: 'M24 62 L24 44 L40 42 L60 40 Q72 26 92 24 L104 24 Q110 24 112 32 L124 34 L150 40 L200 52 L226 58 Q232 60 232 64 L232 66 L60 66 Z',
      glass: 'M114 33 L140 37.5 L136 40 L114 37 Z', pillars: [],
      detail: 'M117 33.5 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 Z',
      strokes: ['M108 31 Q128 24 146 37'],
      accent: 'M2 18 L8 18 L8 46 L2 46 Z M4 22 L30 22 L30 30 L4 30 Z M12 30 L16 30 L20 46 L16 46 Z M206 72 L238 72 L238 76 L206 76 Z M232 60 L238 60 L238 76 L234 76 Z',
      head: '', tail: 'M3 48 L9 48 L9 52 L3 52 Z', stripe: 'M24 50 L232 60 L232 63 L24 53 Z' }
  };
  KINDS.exotic = { ...KINDS.mid, name: 'Exotic' };
  KINDS.euro = { ...KINDS.rear, name: 'Classic Euro' };
  KINDS.jdm = { ...KINDS.sedan, name: 'Classic JDM', accent: KINDS.sedan.accent + ' M16 33 L46 31 L47 35 L17 37 Z M30 36 L33 36 L35 45 L32 45 Z' };
  const ORDER = ['sedan', 'hatch', 'wagon', 'micro', 'crossover', 'suv', 'offroad', 'truck', 'bus', 'pony', 'muscle', 'rear', 'mid', 'convertible', 'roadster', 'f1', 'exotic', 'euro', 'jdm'];
  const DEFAULT = { kind: 'hatch', paint: '#1f4fbf', wheelStyle: 'five', wheel: '#1d1f23', tint: '#4b5f70', accent: '#141518', caliper: '#d8322a', stripe: false };

  let uid = 0;
  const f = n => (+n).toFixed(1);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = o => { const kind = o && o.kind === 'hatchback' ? 'hatch' : o && o.kind; return { ...DEFAULT, ...(o || {}), kind: KINDS[kind] ? kind : DEFAULT.kind }; };

  function body(k) {
    if (k.full) return k.top;
    const r = k.ar, dx = Math.sqrt(r * r - (k.by - k.wy) ** 2), [wr, wf] = k.wheels;
    return k.top + ' L' + f(wf + dx) + ' ' + k.by + ' A' + r + ' ' + r + ' 0 1 0 ' + f(wf - dx) + ' ' + k.by +
      ' L' + f(wr + dx) + ' ' + k.by + ' A' + r + ' ' + r + ' 0 1 0 ' + f(wr - dx) + ' ' + k.by + ' Z';
  }
  function well(k, cx) {
    const r = k.ar - 0.5, dx = Math.sqrt(r * r - (k.by - k.wy) ** 2);
    return '<path d="M' + f(cx - dx) + ' ' + k.by + ' A' + r + ' ' + r + ' 0 1 1 ' + f(cx + dx) + ' ' + k.by + ' Z" fill="#0b0c0e"/>';
  }
  function wheel(cx, cy, tr, o) {
    const st = WHEEL_STYLES.find(w => w.id === o.wheelStyle) || WHEEL_STYLES[0], rim = tr * 0.68;
    const pt = (deg, r) => f(cx + r * Math.cos(deg * Math.PI / 180)) + ' ' + f(cy + r * Math.sin(deg * Math.PI / 180));
    let s = '<circle cx="' + cx + '" cy="' + cy + '" r="' + tr + '" fill="#111316"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + f(tr - 1.2) + '" fill="none" stroke="#2a2d33" stroke-width="1"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + f(rim) + '" fill="#0b0c0e"/>';
    const ro = rim * 0.86, ri = rim * 0.52;
    s += '<path d="M' + pt(-80, ro) + ' A' + f(ro) + ' ' + f(ro) + ' 0 0 1 ' + pt(-20, ro) + ' L' + pt(-20, ri) + ' A' + f(ri) + ' ' + f(ri) + ' 0 0 0 ' + pt(-80, ri) + ' Z" fill="' + o.caliper + '"/>';
    if (st.n) {
      for (let i = 0; i < st.n; i++) { const a = i * 360 / st.n - 90; s += '<path d="M' + pt(a, rim * 0.2) + ' L' + pt(a, rim * 0.94) + '" stroke="' + o.wheel + '" stroke-width="' + st.w + '" stroke-linecap="round"/>'; }
    } else {
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + f(rim * 0.92) + '" fill="' + o.wheel + '"/><circle cx="' + cx + '" cy="' + cy + '" r="' + f(rim * 0.55) + '" fill="#000" opacity=".22"/>';
    }
    return s + '<circle cx="' + cx + '" cy="' + cy + '" r="' + f(rim) + '" fill="none" stroke="' + o.wheel + '" stroke-width="1.8"/>' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + f(rim * 0.2) + '" fill="' + o.wheel + '"/>';
  }
  function colors(o) {
    const acc = o.accent === 'body' ? o.paint : o.accent;
    const stripe = o.kind === 'bus' && lum(acc) < 0.3 ? '#f2f2ef' : acc.toLowerCase() === o.paint.toLowerCase() ? (lum(o.paint) > 0.6 ? '#16171a' : '#f2f2ef') : acc;
    return { acc, stripe };
  }
  function lum(hex) { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; }

  // Full side-view avatar. opt.width (px or CSS), opt.shadow (ground shadow, default true)
  // Dec 15: the simple drawn side-view cars are retired everywhere; side() and silhouette() now return the real car photo (repainted)
  function side(raw, opt) {
    opt = opt || {}; const w = opt.width == null ? '100%' : (typeof opt.width === 'number' ? opt.width + 'px' : String(opt.width));
    return '<span style="display:block;width:' + w + ';max-width:100%">' + pic(raw, { flip: opt.flip }) + '</span>';
  }
  function sideVector(raw, opt) {
    opt = opt || {}; const o = norm(raw), k = KINDS[o.kind], id = 'pmr' + Math.random().toString(36).slice(2, 7) + (++uid), b = body(k), c = colors(o);
    const w = opt.width == null ? '100%' : opt.width;
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 96" width="' + w + '" style="display:block;overflow:visible" role="img" aria-label="' + esc(k.name) + '">' +
      '<defs><clipPath id="' + id + '"><path d="' + b + '"/></clipPath><clipPath id="' + id + 'g"><path d="' + k.glass + '"/></clipPath></defs>';
    if (opt.shadow !== false) s += '<ellipse cx="' + f((k.x0 + k.x1) / 2) + '" cy="86" rx="' + f((k.x1 - k.x0) / 2 + 2) + '" ry="4.5" fill="#000" opacity=".35"/>';
    if (k.spare) s += '<circle cx="' + k.spare[0] + '" cy="' + k.spare[1] + '" r="' + k.spare[2] + '" fill="#111316"/><circle cx="' + k.spare[0] + '" cy="' + k.spare[1] + '" r="' + f(k.spare[2] * 0.55) + '" fill="' + o.wheel + '"/>';
    if (!k.full) s += k.wheels.map(cx => well(k, cx)).join('');
    s += '<path d="' + b + '" fill="' + o.paint + '"/>';
    s += '<g clip-path="url(#' + id + ')">' + (o.stripe ? '<path d="' + k.stripe + '" fill="' + c.stripe + '"/>' : '') +
      '<rect x="0" y="' + k.lo + '" width="240" height="40" fill="#000" opacity=".22"/>' +
      '<rect x="0" y="' + k.hi[0] + '" width="240" height="' + k.hi[1] + '" fill="#fff" opacity=".16"/></g>';
    s += '<path d="' + k.glass + '" fill="' + o.tint + '"/>' +
      '<g clip-path="url(#' + id + 'g)"><path d="M' + k.refl + ' 0 l16 0 l-34 96 l-16 0 Z" fill="#fff" opacity=".16"/></g>';
    s += k.pillars.map(p => '<path d="M' + p[0] + ' ' + p[1] + ' L' + p[2] + ' ' + p[3] + '" stroke="' + o.paint + '" stroke-width="4.5"/>').join('');
    if (k.detail) s += '<path d="' + k.detail + '" fill="#000" opacity=".55"/>';
    if (k.seams) s += '<path d="' + k.seams + '" stroke="#000" stroke-opacity=".35" stroke-width="1.4" fill="none"/>';
    s += '<path d="' + k.accent + '" fill="' + c.acc + '"/>';
    const FR = k.flareR || 24;
    if (k.flares) s += k.wheels.map(cx => '<path d="M' + (cx - FR) + ' ' + k.by + ' A' + FR + ' ' + FR + ' 0 0 1 ' + (cx + FR) + ' ' + k.by + '" fill="none" stroke="' + c.acc + '" stroke-width="5"/>').join('');
    if (k.strokes) s += k.strokes.map(d => '<path d="' + d + '" fill="none" stroke="' + c.acc + '" stroke-width="3" stroke-linecap="round"/>').join('');
    s += (k.head ? '<path d="' + k.head + '" fill="#f5f2e4"/>' : '') + '<path d="' + k.tail + '" fill="#d42a24"/>';
    s += '<path d="' + b + '" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="1.2" stroke-linejoin="round"/>';
    s += k.wheels.map(cx => wheel(cx, k.wy, k.tr, o)).join('');
    return s + '</svg>';
  }
  // Flat silhouette for far-zoom markers and pickers.
  function silhouette(kind, paint, width) {
    const w = width == null ? '100%' : (typeof width === 'number' ? width + 'px' : String(width));
    return '<span style="display:block;width:' + w + ';max-width:100%">' + pic({ kind: kind, paint: paint || '#c6cfdc' }, { parts: false }) + '</span>';
  }
  function silhouetteVector(kind, paint, width) {
    const k = KINDS[kind] || KINDS[DEFAULT.kind];
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + (k.x0 - 2) + ' 4 ' + (k.x1 - k.x0 + 4) + ' 84" width="' + (width || '100%') + '" style="display:block">' +
      '<path d="' + body(k) + '" fill="' + (paint || '#c6cfdc') + '" stroke="#000" stroke-opacity=".45" stroke-width="2"/>' +
      '<path d="' + k.glass + '" fill="#000" opacity=".45"/>' +
      k.wheels.map(cx => '<circle cx="' + cx + '" cy="' + k.wy + '" r="' + k.tr + '" fill="#0f1114"/>').join('') + '</svg>';
  }
  // Top-down car for the navigation puck (points up; rotate the element to the heading).
  function top(raw, width) {
    const o = norm(raw), c = colors(o), view = KINDS[o.kind].topView || (o.kind === 'mid' ? 'mid' : 'car');
    const truck = view === 'truck', mid = view === 'mid', boxy = view === 'boxy', open = view === 'open', dy = mid ? -6 : truck || boxy ? -3 : 0;
    const bodyD = truck || boxy ? 'M8 9 Q8 2 20 2 Q32 2 32 9 L33 64 Q33 70 20 70 Q7 70 7 64 Z' : 'M8 10 Q8 3 20 3 Q32 3 32 10 L33 60 Q33 69 20 69 Q7 69 7 60 Z';
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 72" width="' + (width || 40) + '" style="display:block;overflow:visible">' +
      '<path d="' + bodyD + '" fill="' + o.paint + '"/>';
    if (o.stripe) s += '<path d="M16.6 3.2 L19 3.2 L19 69 L16.6 69 Z M21 3.2 L23.4 3.2 L23.4 69 L21 69 Z" fill="' + c.stripe + '"/>';
    s += '<path d="M10.5 ' + (22 + dy) + ' Q20 ' + (18 + dy) + ' 29.5 ' + (22 + dy) + ' L28 ' + (31 + dy) + ' Q20 ' + (29 + dy) + ' 12 ' + (31 + dy) + ' Z" fill="' + o.tint + '"/>';
    if (open) s += '<path d="M11.5 32 L28.5 32 L28.5 46 L11.5 46 Z" fill="#0e1014"/><path d="M13 36 h6 v8 h-6 Z M21 36 h6 v8 h-6 Z" fill="#2a2d33"/>';
    else s += '<path d="M11.5 ' + (32 + dy) + ' Q20 ' + (30 + dy) + ' 28.5 ' + (32 + dy) + ' L28.5 ' + (truck ? 38 : boxy ? 58 : 46) + ' Q20 ' + (truck ? 39 : boxy ? 59 : 48) + ' 11.5 ' + (truck ? 38 : boxy ? 58 : 46) + ' Z" fill="#fff" opacity=".09"/>';
    if (open) {}
    else if (boxy) s += '<path d="M12 60 L28 60 L28 64 L12 64 Z" fill="' + o.tint + '"/>';
    else if (truck) s += '<path d="M12 39.5 L28 39.5 L28 42 L12 42 Z" fill="' + o.tint + '"/><path d="M10 44 L30 44 L30 66 Q20 67 10 66 Z" fill="#000" opacity=".3"/><path d="M10 44 L30 44" stroke="#000" stroke-opacity=".4"/>';
    else if (mid) s += '<path d="M13 44 L27 44 M13 48 L27 48 M13 52 L27 52 M13 56 L27 56" stroke="#000" stroke-opacity=".45" stroke-width="1.6"/>';
    else s += '<path d="M12 48 Q20 50 28 48 L29 55 Q20 57 11 55 Z" fill="' + o.tint + '"/>';
    s += '<path d="M9.5 6.5 L15 4.8 L14.5 8 L9.5 9.6 Z M30.5 6.5 L25 4.8 L25.5 8 L30.5 9.6 Z" fill="#fff8d8"/>' +
      '<path d="M8.5 ' + (truck ? 66 : 64.5) + ' L13 ' + (truck ? 68.5 : 67.5) + ' L13 ' + (truck ? 69.6 : 68.6) + ' L9 ' + (truck ? 68.5 : 67.5) + ' Z M31.5 ' + (truck ? 66 : 64.5) + ' L27 ' + (truck ? 68.5 : 67.5) + ' L27 ' + (truck ? 69.6 : 68.6) + ' L31 ' + (truck ? 68.5 : 67.5) + ' Z" fill="#e0302a"/>' +
      '<path d="M5.5 ' + (25 + dy) + ' L8 ' + (24 + dy) + ' L8 ' + (28 + dy) + ' L5.5 ' + (28 + dy) + ' Z M34.5 ' + (25 + dy) + ' L32 ' + (24 + dy) + ' L32 ' + (28 + dy) + ' L34.5 ' + (28 + dy) + ' Z" fill="' + o.paint + '" stroke="#000" stroke-opacity=".5" stroke-width=".8"/>' +
      '<path d="' + bodyD + '" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="1.1"/>';
    return s + '</svg>';
  }
  // Map marker HTML. mode 'dot' (city zoom) or 'card' (street zoom). me = the signed-in user.
  function marker(raw, opt) {
    opt = opt || {}; const o = norm(raw), ring = opt.me ? '#FE5807' : o.paint;
    if (opt.mode === 'dot') {
      return '<div style="width:36px;height:36px;box-sizing:border-box;border-radius:50%;background:#2b3344;border:2.5px solid ' + ring + ';box-shadow:0 3px 10px rgba(0,0,0,.45);display:grid;place-items:center;cursor:pointer" title="' + esc(opt.name) + '">' +
        '<div style="width:32px">' + pic(o) + '</div></div>';
    }
    return '<div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;filter:drop-shadow(0 4px 10px rgba(0,0,0,.45))">' +
      '<div style="padding:6px 10px 5px;border-radius:14px;background:#2b3344;border:1.5px solid ' + (opt.me ? '#FE5807' : 'rgba(255,255,255,.14)') + ';display:flex;flex-direction:column;align-items:center;gap:1px">' +
      '<div style="width:88px">' + pic(o) + '</div>' +
      '<div style="font:700 11px/1.2 Archivo,sans-serif;color:#fff;white-space:nowrap;max-width:96px;overflow:hidden;text-overflow:ellipsis">' + esc(opt.name || '') + '</div></div>' +
      '<div style="width:0;height:0;border:6px solid transparent;border-top:7px solid ' + (opt.me ? '#FE5807' : '#2b3344') + ';margin-top:-1px"></div></div>';
  }
  // Several nearby people at city zoom: one badge with a count, ringed in their paint colors.
  function cluster(paints, count) {
    const p = paints.slice(0, 6), n = p.length, r = 16.5, C = 2 * Math.PI * r;
    const arcs = p.map((c, i) => '<circle cx="20" cy="20" r="' + r + '" fill="none" stroke="' + c + '" stroke-width="3.5" stroke-dasharray="' + f(C / n - 1.5) + ' ' + f(C - C / n + 1.5) + '" stroke-dashoffset="' + f(-C * i / n) + '" transform="rotate(-90 20 20)"/>').join('');
    return '<div style="width:40px;height:40px;cursor:pointer;filter:drop-shadow(0 3px 8px rgba(0,0,0,.45))"><svg viewBox="0 0 40 40" width="40" height="40" style="display:block">' +
      '<circle cx="20" cy="20" r="18.5" fill="#2b3344"/>' + arcs +
      '<text x="20" y="25" text-anchor="middle" font-family="Archivo,sans-serif" font-weight="800" font-size="14" fill="#fff">' + count + '</text></svg></div>';
  }
  // Rendered body photos (silver studio shots on #121b27). tint() repaints the body in any color.
  const photo = { base: /(^|\.)petrolmeets\.com$|netlify\.app$/.test(location.hostname) ? '/assets/bodies/' : 'assets/bodies/', bg: '#121b27', cache: {}, pending: {}, last: {} };
  const photoPath = kind => photo.base + (KINDS[kind] ? kind : DEFAULT.kind) + '.webp';
  function photoUrl(kind, paint) { return photo.cache[kind + paint] || photoPath(kind); }
  const WHEEL_FIX = { euro: [[71 / 300, 107 / 150, 17 / 150], [212 / 300, 107 / 150, 17 / 150]], jdm: [[78 / 300, 106 / 150, 17 / 150], [219 / 300, 106 / 150, 17 / 150]], exotic: [[77 / 300, 104 / 150, 20 / 150], [229 / 300, 103 / 150, 21 / 150]] }; // per-photo [cx/W, cy/H, R/H] overrides, replaces detection
  const partsKey = p => p ? '|' + [p.wheel, p.caliper, p.accent === 'body' ? 'body' : p.accent, p.tint, p.rim || ''].join(',') : '';
  const rgbOf = hex => { const h = String(hex || '#888').replace('#', ''), v = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
  // parts (optional): { wheel, caliper, accent, tint } — repaints rims, calipers, dark trim and glass on the photo.
  // Per-kind analysis (pixels, luminance, background mask, wheels) is done once; each repaint is then a single fast pass.
  const base = {}, baseP = {}, CACHE_MAX = 80;
  function analyze(kind) {
    if (base[kind]) return Promise.resolve(base[kind]);
    if (baseP[kind]) return baseP[kind];
    return (baseP[kind] = new Promise(res => {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => {
        try {
          const W = im.naturalWidth, H = im.naturalHeight, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          const ctx = cv.getContext('2d'); ctx.drawImage(im, 0, 0);
          const id = ctx.getImageData(0, 0, W, H), d = id.data, n = W * H, Ls = new Float32Array(n);
          const vals = [];
          for (let i = 0; i < n; i++) { const L = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255; Ls[i] = L; if (L > 0.22) vals.push(L); }
          vals.sort((a, b) => a - b);
          const hiL = vals.length ? vals[Math.floor(vals.length * 0.92)] : 0.85;
          const bg = new Uint8Array(n);
          {
            const q = [];
            const isBg = i => { const r = d[i * 4], b = d[i * 4 + 2]; return Ls[i] < 0.28 && (b - r) > 9; };
            for (let x = 0; x < W; x++) q.push(x, (H - 1) * W + x);
            for (let y = 0; y < H; y++) q.push(y * W, y * W + W - 1);
            while (q.length) { const i = q.pop(); if (bg[i] || !isBg(i)) continue; bg[i] = 1; const x = i % W, y = (i / W) | 0; if (x > 0) q.push(i - 1); if (x < W - 1) q.push(i + 1); if (y > 0) q.push(i - W); if (y < H - 1) q.push(i + W); }
          }
          // Find the two wheels: columns with the most dark (tyre) pixels in the lower half, ignoring the ground-shadow rows.
          const wheels = [], rowOK = new Uint8Array(H).fill(1);
          let topY = H, botY = 0, minX = W, maxX = 0;
          {
            for (let i = 0; i < n; i++) if (!bg[i]) { const x = i % W, y = (i / W) | 0; if (y < topY) topY = y; if (y > botY) botY = y; if (x < minX) minX = x; if (x > maxX) maxX = x; }
            const span = maxX - minX + 1, dark = i => !bg[i] && Ls[i] < 0.2;
            for (let y = 0; y < H; y++) { let c = 0; for (let x = minX; x <= maxX; x++) if (dark(y * W + x)) c++; rowOK[y] = c < span * 0.55 ? 1 : 0; }
            const y0 = Math.ceil(topY + (botY - topY) * 0.45), col = new Float32Array(W), sm = new Float32Array(W);
            for (let x = minX; x <= maxX; x++) { let c = 0; for (let y = y0; y <= botY; y++) if (rowOK[y] && dark(y * W + x)) c++; col[x] = c; }
            let mx = 0;
            for (let x = 0; x < W; x++) { let t = 0, k = 0; for (let j = -3; j <= 3; j++) if (x + j >= 0 && x + j < W) { t += col[x + j]; k++; } sm[x] = t / k; mx = Math.max(mx, sm[x]); }
            const runs = []; let s0 = -1;
            for (let x = 0; x <= W; x++) { const on = x < W && sm[x] > mx * 0.5; if (on && s0 < 0) s0 = x; if (!on && s0 >= 0) { runs.push([s0, x - 1]); s0 = -1; } }
            runs.filter(r => r[1] - r[0] > span * 0.06).sort((p, q2) => (q2[1] - q2[0]) - (p[1] - p[0])).slice(0, 2).forEach(([p, q2]) => {
              const cx = (p + q2) / 2, R = (q2 - p) / 2; let yb = botY;
              for (let y = botY; y >= y0; y--) if (rowOK[y] && !bg[y * W + Math.round(cx)]) { yb = y; break; }
              wheels.push({ cx, cy: yb - R, R });
            });
            if (WHEEL_FIX[kind]) wheels.splice(0, wheels.length, ...WHEEL_FIX[kind].map(([x, y, r]) => ({ cx: x * W, cy: y * H, R: r * H })));
          }
          wheels.forEach(w => { const v = []; for (let y = Math.floor(w.cy - w.R * 0.7); y <= w.cy + w.R * 0.7; y++) for (let x = Math.floor(w.cx - w.R * 0.7); x <= w.cx + w.R * 0.7; x++) { if (x < 0 || y < 0 || x >= W || y >= H) continue; const dx = x - w.cx, dy = y - w.cy; if (dx * dx + dy * dy < (w.R * 0.7) ** 2) v.push(Ls[y * W + x]); } v.sort((p, q2) => p - q2); w.hi = Math.max(0.12, v.length ? v[Math.floor(v.length * 0.95)] : 0.5); });
          res(base[kind] = { W, H, n, src: d, Ls, bg, wheels, rowOK, topY, botY, hiL, cv, ctx });
        } catch (e) { res(null); }
      };
      im.onerror = () => res(null);
      im.src = photoPath(kind);
    }));
  }
  function remember(key, url) {
    photo.cache[key] = url; photo.order = photo.order || []; photo.order.push(key);
    while (photo.order.length > CACHE_MAX) delete photo.cache[photo.order.shift()];
    return url;
  }
  const RIMG = {}, RIMP = {}, RIMT = {};
  function loadRim(id) {
    if (!id || !RIM_IDS[id] || RIMG[id]) return Promise.resolve();
    return RIMP[id] || (RIMP[id] = new Promise(res => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { RIMG[id] = im; res(); }; im.onerror = () => res(); im.src = photo.base.replace('bodies/', 'rims/') + id + '.webp'; }));
  }
  function rimColor(hex) { hex = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#1d1f23'; const L = lum(hex); if (L >= 0.2) return hex; const c = rgbOf(hex), k = 0.38; return 'rgb(' + c.map(v => Math.round(v + (128 - v) * k)).join(',') + ')'; }
  function rimArt(id, col) {
    const key = id + col; if (RIMT[key]) return RIMT[key];
    const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d');
    x.drawImage(RIMG[id], 0, 0, 160, 160); x.globalCompositeOperation = 'source-in'; x.fillStyle = col; x.fillRect(0, 0, 160, 160);
    x.globalCompositeOperation = 'source-atop'; const g = x.createRadialGradient(52, 46, 6, 80, 80, 84);
    g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(0.55, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.32)'); x.fillStyle = g; x.fillRect(0, 0, 160, 160);
    return (RIMT[key] = c);
  }
  // Draws the chosen rim into each detected wheel. s = scale of the target canvas vs the body photo; flipW mirrors (livery wraps face the other way).
  function drawRims(ctx, wheels, parts, s, flipW) {
    if (!RIMG[parts.rim]) return false;
    const art = rimArt(parts.rim, rimColor(parts.wheel));
    for (const w of wheels) {
      const cx = (flipW ? flipW - w.cx : w.cx) * s, cy = w.cy * s, r = w.R * 0.72 * s;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r * 0.98, 0, 7); ctx.fillStyle = '#0a0b0d'; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.74, 0, 7); ctx.fillStyle = '#34373d'; ctx.fill();
      if (parts.caliper) { ctx.beginPath(); ctx.arc(cx, cy, r * 0.6, Math.PI * (flipW ? 1.5 : 1.1), Math.PI * (flipW ? 1.9 : 1.5)); ctx.lineWidth = r * 0.3; ctx.lineCap = 'round'; ctx.strokeStyle = parts.caliper; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.16, 0, 7); ctx.fillStyle = '#16181b'; ctx.fill();
      ctx.drawImage(art, cx - r, cy - r, 2 * r, 2 * r); ctx.restore();
    }
    return true;
  }
  function wrapPic(src, kind, parts, opt) {
    const key = 'w:' + src + partsKey(parts), done = photo.cache[key];
    if (!done) Promise.all([analyze(kind), loadRim(parts.rim), new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; })]).then(([A, , im]) => {
      if (!A || !im || !RIMG[parts.rim]) return;
      const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      drawRims(x, A.wheels, parts, c.width / A.W, 0);
      const u = remember(key, c.toDataURL('image/png'));
      try { document.querySelectorAll('img[data-pmw="' + key + '"]').forEach(e => { e.src = u; }); } catch (e) {}
    });
    return '<img data-pmw="' + esc(key) + '" src="' + (done || src) + '" alt="" draggable="false" style="display:block;width:' + (opt.width || '100%') + ';aspect-ratio:2/1;object-fit:contain;pointer-events:none;-webkit-user-drag:none' + (opt.flip ? ';transform:scaleX(-1)' : '') + '">';   // Dec 24 (Wes): every car faces the way its photo and livery art were drawn, so they all match and numbers read right
  }
  // Synchronous repaint — returns null if the kind hasn't been analysed yet.
  function paintNow(kind, paint, cut, parts) {
    const key = (cut ? 'c:' : '') + kind + (paint || '') + partsKey(parts);
    if (photo.cache[key]) return photo.cache[key];
    const A = base[kind]; if (!A) return null;
    try {
      const { W, H, n, bg, wheels, rowOK, topY, botY, hiL, cv, ctx } = A;
      const Ls = cut ? new Float32Array(A.Ls) : A.Ls, id = ctx.createImageData(W, H), d = id.data; d.set(A.src);
      const h = String(paint || '#c0c0c0').replace('#', ''), pv = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16);
      const pr = pv >> 16 & 255, pg = pv >> 8 & 255, pb = pv & 255;
      const inWheel = (x, y, s) => { for (const w of wheels) { const dx = x - w.cx, dy = y - w.cy; if (dx * dx + dy * dy < (w.R * s) ** 2) return w; } return null; };
          const shadeTo = (j, rgb, L, lo, hi) => { const k = lo + hi * L; d[j] = Math.min(255, rgb[0] * k); d[j + 1] = Math.min(255, rgb[1] * k); d[j + 2] = Math.min(255, rgb[2] * k); };
          const pWheel = parts && rgbOf(parts.wheel), pCal = parts && rgbOf(parts.caliper), pTint = parts && rgbOf(parts.tint);
          const accHex = parts ? (parts.accent === 'body' ? paint : parts.accent) : null, pAcc = accHex && rgbOf(accHex), accLight = accHex && lum(accHex) > 0.22;
          const hiWheel = Math.max(0.35, hiL);
      const skip = new Uint8Array(n);
      if (parts && wheels.length) for (let i = 0; i < n; i++) {
            if (bg[i]) continue;
            const x = i % W, y = (i / W) | 0, j = i * 4, L = Ls[i];
            const w = inWheel(x, y, 1.12);
            if (w) {
              const dx = x - w.cx, dy = y - w.cy, rr = Math.sqrt(dx * dx + dy * dy) / w.R;
              if (rr > 0.7) { if (L < 0.2 || dy > w.R * 0.2) { skip[i] = 1; continue; } }
              else {
              skip[i] = 1;
              const r = d[j], g = d[j + 1], b = d[j + 2];
              if (r > 70 && r > g * 1.5 && r > b * 1.5) shadeTo(j, pCal, r / 255, 0.3, 0.95);
              else shadeTo(j, pWheel, Math.min(1.1, L / w.hi), 0.1, 1.0);
              continue;
              }
            }
            if (L >= 0.2 || !rowOK[y]) continue;
            const fy = (y - topY) / Math.max(1, botY - topY);
            if (fy < 0.5) { skip[i] = 1; const k = 0.55 + L * 2.2; d[j] = d[j] * 0.35 + pTint[0] * k * 0.65; d[j + 1] = d[j + 1] * 0.35 + pTint[1] * k * 0.65; d[j + 2] = d[j + 2] * 0.35 + pTint[2] * k * 0.65; }
            else if (accLight && fy > 0.6) { skip[i] = 1; shadeTo(j, pAcc, L / 0.2, 0.3, 0.75); }
          }
          if (cut) {
            for (let i = 0; i < n; i++) {
              if (bg[i]) { d[i * 4 + 3] = 0; Ls[i] = 0; continue; }
              let nb = 0; for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < n && bg[j]) nb++;
              if (nb) d[i * 4 + 3] = 255 * (1 - nb / 5);
            }
          }
          if (paint) for (let i = 0; i < n; i++) {
            if (skip[i]) continue;
            const L = Ls[i], t = Math.max(0, Math.min(1, (L - 0.2) / 0.16)); if (!t) continue;
            const Ln = Math.max(0, Math.min(1.15, (L - 0.2) / Math.max(0.2, hiL - 0.2)));
            const k = 0.22 + 0.95 * Ln, wh = Math.max(0, Ln - 0.92) * 3.5;
            const j = i * 4;
            const r = Math.min(255, pr * k + (255 - pr * k) * wh), g = Math.min(255, pg * k + (255 - pg * k) * wh), b = Math.min(255, pb * k + (255 - pb * k) * wh);
            d[j] = d[j] * (1 - t) + r * t; d[j + 1] = d[j + 1] * (1 - t) + g * t; d[j + 2] = d[j + 2] * (1 - t) + b * t;
          }
      ctx.putImageData(id, 0, 0);
      if (parts && parts.rim && !drawRims(ctx, wheels, parts, 1, 0)) return null;
      photo.last[(cut ? 'c:' : '') + kind] = remember(key, cv.toDataURL('image/png'));
      return photo.cache[key];
    } catch (e) { return photoPath(kind); }
  }
  function tint(kind, paint, cut, parts) {
    const now = paintNow(kind, paint, cut, parts);
    if (now) return Promise.resolve(now);
    return Promise.all([analyze(kind), loadRim(parts && parts.rim)]).then(([A]) => A ? (paintNow(kind, paint, cut, parts) || photoPath(kind)) : photoPath(kind));
  }
  // Car image (your body photo, repainted, background removed). Swaps in once the repaint is ready.
  function pic(raw, opt) {
    opt = opt || {};
    { const w0 = raw && raw.wrap, kd = raw && (raw.kind === 'hatchback' ? 'hatch' : raw.kind);   // Dec 15: full livery wraps are pre-made images per body; they face left like the body photos but are shown unmirrored so numbers and text read correctly
      if (w0 && /^\/assets\/liveries\/[a-z0-9_]+\/$/.test(w0) && RIM_IDS[raw.wheelStyle] && opt.parts !== false) return wrapPic(w0 + (KINDS[kd] ? kd : DEFAULT.kind) + '.webp', KINDS[kd] ? kd : DEFAULT.kind, { rim: raw.wheelStyle, wheel: raw.wheel, caliper: raw.caliper || DEFAULT.caliper }, opt);
      if (w0 && /^\/assets\/liveries\/[a-z0-9_]+\/$/.test(w0)) return '<img src="' + w0 + (KINDS[kd] ? kd : DEFAULT.kind) + '.webp" alt="" draggable="false" style="display:block;width:' + (opt.width || '100%') + ';aspect-ratio:2/1;object-fit:contain;pointer-events:none;-webkit-user-drag:none' + (opt.flip ? ';transform:scaleX(-1)' : '') + '">'; } const o = norm(raw), parts = opt.parts === false ? null : { wheel: o.wheel, caliper: o.caliper, accent: o.accent, tint: o.tint, rim: RIM_IDS[o.wheelStyle] ? o.wheelStyle : '' }, key = 'c:' + o.kind + o.paint + partsKey(parts), url = paintNow(o.kind, o.paint, true, parts);
    if (!url) tint(o.kind, o.paint, true, parts).then(u => { try { document.querySelectorAll('img[data-pmr="' + key + '"]').forEach(im => { im.src = u; }); } catch (e) {} });
    return '<img data-pmr="' + esc(key) + '" src="' + (url || photo.last['c:' + o.kind] || photoPath(o.kind)) + '" alt="' + esc(KINDS[o.kind].name) + '" draggable="false" style="display:block;width:' + (opt.width || '100%') + ';aspect-ratio:2/1;object-fit:contain;pointer-events:none;-webkit-user-drag:none' + (opt.flip ? ';transform:scaleX(-1)' : '') + '">';
  }
  // Standing car for the 3D map. el = the [data-pmr-stand] element. r = heading on screen (deg), pitch = map pitch.
  function stand(raw, width) {
    return '<div data-pmr-stand style="width:' + width + 'px;transform-origin:50% 88%;transform-style:preserve-3d">' + pic(raw) + '</div>';
  }
  function face(el, r, pitch, flat) {
    if (!el) return;
    const s = Math.sin(r * Math.PI / 180), im = el.querySelector('img');
    if (s > 0.25) el.dataset.face = 'r'; else if (s < -0.25) el.dataset.face = 'l';
    if (im) im.style.transform = el.dataset.face === 'l' ? '' : 'scaleX(-1)';
    el.style.transform = flat ? '' : 'rotateZ(' + (-r).toFixed(1) + 'deg) rotateX(' + (-(pitch || 0)).toFixed(1) + 'deg)';
  }
  function wheelOnly(style, color, width) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="' + (width || 40) + '" style="display:block">' + wheel(20, 20, 18, { ...DEFAULT, wheelStyle: style, wheel: color, caliper: '#3a3d44' }) + '</svg>';
  }

  function shade(hex, a) {
    const h = String(hex || '#888').replace('#', ''), n = parseInt(h.length === 3 ? h.replace(/./g, c => c + c) : h, 16);
    const m = v => Math.max(0, Math.min(255, Math.round(a < 0 ? v * (1 + a) : v + (255 - v) * a)));
    return 'rgb(' + m(n >> 16 & 255) + ',' + m(n >> 8 & 255) + ',' + m(n & 255) + ')';
  }
  function car3dBase(raw) {
    const R = window.PMRide, o = norm(raw), view = (KINDS[o.kind] || {}).topView || (o.kind === 'mid' ? 'mid' : 'car');
    const W = 56, H = 80, boxy = view === 'boxy' || view === 'truck';
    const bodyD = boxy ? 'M8 9 Q8 2 20 2 Q32 2 32 9 L33 64 Q33 70 20 70 Q7 70 7 64 Z' : 'M8 10 Q8 3 20 3 Q32 3 32 10 L33 60 Q33 69 20 69 Q7 69 7 60 Z';
    const cab = { car: [22, 55], boxy: [20, 62], truck: [20, 42], mid: [16, 44] }[view];
    const sv = (inner, z, xf, org) => '<svg viewBox="0 0 40 72" preserveAspectRatio="none" width="' + W + '" height="' + H + '" style="position:absolute;left:0;top:0;overflow:visible;transform-origin:' + (org || '50% 50%') + ';transform:translateZ(' + z + 'px)' + (xf || '') + '">' + inner + '</svg>';
    const side = shade(o.paint, -0.45), side2 = shade(o.paint, -0.3), gid = 'pmg' + Math.random().toString(36).slice(2, 7);
    let s = '';
    const tires = '<rect x="3.2" y="10" width="6.4" height="15" rx="2.6" fill="#0d0e10"/><rect x="30.4" y="10" width="6.4" height="15" rx="2.6" fill="#0d0e10"/><rect x="3.2" y="48" width="6.4" height="15" rx="2.6" fill="#0d0e10"/><rect x="30.4" y="48" width="6.4" height="15" rx="2.6" fill="#0d0e10"/>';
    for (let z = 0; z <= 11; z += 1) s += sv(tires, z);
    s += sv(tires.replace(/#0d0e10/g, '#2a2d33'), 11.5);
    for (let z = 4; z <= 19; z += 1) s += sv('<path d="' + bodyD + '" fill="' + (z < 10 ? side : side2) + '"/>', z);
    s += sv(top(o, W).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '') +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient></defs>' +
      '<path d="' + bodyD + '" fill="url(#' + gid + ')"/>', 20);
    if (cab) {
      const [y0, y1] = cab, cy = (y0 + y1) / 2, org = '50% ' + (cy / 72 * 100).toFixed(1) + '%';
      const cabD = 'M11 ' + (y0 + 2) + ' Q20 ' + (y0 - 2) + ' 29 ' + (y0 + 2) + ' L29 ' + (y1 - 1) + ' Q20 ' + (y1 + 1) + ' 11 ' + (y1 - 1) + ' Z';
      const N = 10;
      for (let i = 0; i <= N; i++) { const t = i / N; s += sv('<path d="' + cabD + '" fill="' + (i < 2 ? side2 : o.tint) + '"/>', 20.5 + i * 1.5, ' scale(' + (1 - t * 0.1).toFixed(3) + ',' + (1 - t * 0.26).toFixed(3) + ')', org); }
      s += sv('<path d="' + cabD + '" fill="' + o.paint + '"/><path d="' + cabD + '" fill="url(#' + gid + ')"/><path d="' + cabD + '" fill="none" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>', 20.5 + N * 1.5 + 0.4, ' scale(.9,.74)', org);
    }
    return '<div style="position:relative;width:' + W + 'px;height:' + H + 'px;transform-style:preserve-3d;z-index:2">' + s + '</div>';
  }
  function arrow3dBase() {
    const d = 'M12 2.5l7.5 18-7.5-4.3-7.5 4.3z';
    const sv = (inner, z) => '<svg viewBox="0 0 24 24" width="58" height="58" style="position:absolute;left:0;top:0;overflow:visible;transform:translateZ(' + z + 'px)">' + inner + '</svg>';
    let s = '';
    for (let z = 0; z <= 9; z++) s += sv('<path d="' + d + '" fill="#a51c1c" stroke="#a51c1c" stroke-width="1.6" stroke-linejoin="round"/>', z);
    s += sv('<path d="' + d + '" fill="#FE5807" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>', 10);
    return '<div style="position:relative;width:58px;height:58px;transform-style:preserve-3d;z-index:2">' + s + '</div>';
  }
  const DEPTH = 0.85; // height of the 3D car relative to full extrusion
  const wrap3d = (inner, w, h, s) => '<div style="position:relative;width:' + (w * s) + 'px;height:' + (h * s) + 'px;transform-style:preserve-3d;z-index:2"><div style="position:absolute;left:0;top:0;transform:scale3d(' + s + ',' + s + ',' + (s * DEPTH) + ');transform-origin:0 0;transform-style:preserve-3d">' + inner + '</div></div>';
  function car3d(raw, scale) { return wrap3d(car3dBase(raw), 56, 80, scale || 1); }
  function arrow3d(scale) { return wrap3d(arrow3dBase(), 58, 58, scale || 1); }

  window.PMRide = { pic, stand, face, car3d, arrow3d, PAINTS, WHEEL_COLORS, TINTS, CALIPERS, ACCENTS, WHEEL_STYLES, RIMS, KINDS, ORDER, DEFAULT, norm, side, silhouette, top, marker, cluster, wheelOnly, photo, photoUrl, tint };
})();
