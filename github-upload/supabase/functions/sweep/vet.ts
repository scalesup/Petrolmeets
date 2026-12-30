// PetrolMeets hands-off vetting (Dec 11 2026, migration 109).
// Goal: a human only sees meets the bot truly can't settle. Order of work for every extracted post:
//   1. close junk (recaps, non-events, outside every market, repeats of meets a human already rejected)
//   2. resolve the venue cheaply (Instagram place tag, the host's usual venues, Mapbox)
//   3. merge duplicates (same host same day, nearby venue, look-alike title; a quick model call when unsure)
//   4. anything still missing goes to the investigator (web search with sources), which runs in the background
//   5. the existing second check decides; only true unknowns reach the Review Queue, with a note on what was tried

export type Market = { name: string; lat: number; lng: number; km: number; region?: string; towns?: string[] };
export type Place = { name: string | null; address: string | null; lat: number; lng: number; src: string };

export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, rad = (x: number) => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function marketFor(markets: Market[], p: { lat: number; lng: number } | null) {
  if (!p) return null;
  let best: { m: Market; km: number } | null = null;
  for (const m of markets) { const d = kmBetween(m, p); if (d <= m.km && (!best || d < best.km)) best = { m, km: d }; }
  return best;
}
export function nearestMarket(markets: Market[], p: { lat: number; lng: number }) {
  return markets.map(m => ({ m, km: kmBetween(m, p) })).sort((a, b) => a.km - b.km)[0] ?? null;
}

// Instagram place tag on the post. "Austin, Texas"-style city tags are useless as a venue, so they're ignored.
const CITY_TAG = /^[^,]{2,40},\s*(texas|tx|nevada|california|oklahoma|louisiana|[a-z ]+)$/i;
export function igPlace(raw: any): Place | null {
  const l = raw?.location;
  if (!l || typeof l !== 'object') return null;
  const lat = Number(l.lat), lng = Number(l.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const name = String(l.name ?? '').trim();
  const address = String(l.address ?? '').trim() || null;
  if (!address && (!name || CITY_TAG.test(name))) return null;
  return { name: name || null, address, lat, lng, src: 'instagram_place_tag' };
}

const STOP = new Set(['the', 'and', 'at', 'of', 'a', 'car', 'cars', 'meet', 'meetup', 'coffee', 'show', 'austin', 'atx', 'tx', 'texas', 'edition',
  'parking', 'lot', 'llc', 'inc', 'co', 'presents', 'x', 'vs', 'with', 'for', 'in', 'on', 'by', 'annual', 'monthly', 'weekly', 'toy', 'drive', '2026', '2027']);
export const words = (s: string | null | undefined) =>
  new Set(String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w)));
export function overlap(a: string | null | undefined, b: string | null | undefined) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

// ---------- duplicate matching ----------
export type Cand = { id: string; title: string; starts_at: string; ends_at: string | null; entry_fee: string | null; status: string; crew_id: string | null;
  venue_id: string | null; venue: string | null; lat: number | null; lng: number | null; human_rejected: boolean };

export function scoreDup(n: { title: string; startsAt: string; crewId: string; venue: string | null; place: { lat: number; lng: number } | null }, c: Cand) {
  const dtH = Math.abs(Date.parse(c.starts_at) - Date.parse(n.startsAt)) / 36e5;
  const sameCrew = !!c.crew_id && c.crew_id === n.crewId;
  const dist = n.place && c.lat != null && c.lng != null ? kmBetween(n.place, { lat: c.lat, lng: c.lng }) : null;
  const titleSim = overlap(n.title, c.title);
  const venueSim = overlap(n.venue, c.venue);
  // Sure: same host within 3h; same spot (<400m) within 3h; same title nearby or same title and venue name
  // (a club can run a morning drive and an afternoon show the same day, so "same host" alone isn't enough)
  if (sameCrew && dtH <= 1 && (dist == null || dist < 3)) return { level: 'sure', why: 'same host, same time and place' };
  if (dist != null && dist < 0.4 && dtH <= 3) return { level: 'sure', why: 'same place and time' };
  if (titleSim >= 0.6 && dtH <= 2 && (dist == null || dist < 10)) return { level: 'sure', why: 'same title, same time' };
  if (titleSim >= 0.5 && venueSim >= 0.5 && dtH <= 3) return { level: 'sure', why: 'same title and venue' };
  // Maybe: worth a quick model call
  // Dec 15: candidates now include the day before and after. A day apart is never "sure" (two-day shows, weekly repeats);
  // the same title at the same place a day apart goes to the model, which knows about date mix-ups (the Giving Grand Prix case).
  if (dtH > 20) return titleSim >= 0.5 && (venueSim >= 0.5 || (dist != null && dist < 1)) ? { level: 'maybe', why: `same title and place, ${Math.round(dtH)} h apart` } : null;
  if (sameCrew || (dist != null && dist < 3) || titleSim >= 0.34 || venueSim >= 0.6) return { level: 'maybe', why: `${sameCrew ? 'same host' : ''}${dist != null ? ` ${dist.toFixed(1)} km apart` : ''} title match ${titleSim.toFixed(2)}`.trim() };
  return null;
}

export const SAME_PROMPT = `Two car-meet listings were found on the same day or a day apart. Decide if they are the SAME event (one event posted twice, re-shared, or announced by a co-host or the venue) or DIFFERENT events (for example a morning meet and an evening cruise by the same club, or two unrelated meets in the same area).
Venue names can differ for one place (a business name vs its address, or a shop that changed names). Titles can differ ("Toy Drive" vs "Christmas Edition").
When they are a day apart: it is the SAME event when one listing is a date mix-up of the other (posted by a different account, a venue or a co-host, or "tomorrow"/"tonight" read from a different posting day), with the same title and place. It is DIFFERENT when the event clearly runs on both days (a two-day show, "day 1 / day 2") or repeats weekly.
Return ONLY JSON: {"same": boolean, "reason": "one short sentence"}`;

// ---------- the investigator ----------
export const INVESTIGATE_PROMPT = `You fill in missing details for a car meet before it goes on a public map. A social post announced it, but something is missing or unclear: listed under "missing".
Use web search to find the answer from reliable sources: the organiser's own website, event pages (Facebook events, Eventbrite, AllEvents, CarShowFinder), the venue's site or Google listing, or other posts about the same event.
Rules:
- Only report a value you found stated in a source, or one the post itself clearly implies. Never guess. If you can't find it, leave it null.
- Every value you report needs at least one source URL, and a short quote or paraphrase of what that page says.
- For a chain (e.g. a coffee shop with several locations), only pick a location if a source or the host's usual venue list says which one.
- Check the date matches the post: the event must be on or after today. A recap of a past event is "not_upcoming".
- If it is not a gathering of cars (a sale, a parts ad, a service promo), answer "not_event".
- The host's usual venues (from past meets on PetrolMeets) are hints, not proof, unless the post says "the usual spot" or names that venue.
Return ONLY JSON:
{"status": "found" | "partial" | "unknown" | "not_upcoming" | "not_event",
 "date": "YYYY-MM-DD" | null, "start_time": "HH:MM" | null, "end_time": "HH:MM" | null,
 "venue_name": string | null, "address": string | null, "city": string | null,
 "evidence": [{"url": string, "says": string}],
 "summary": "one sentence: what you found, or what is still missing and where you looked"}`;

// ---------- host names (Dec 15) ----------
// Instagram display names arrive as fancy Unicode (𝕷𝖔𝖘…), emoji, a person's first name, or just the handle.
export function cleanName(s: string | null | undefined) {
  return String(s ?? '').replace(/[™®©℠]/g, '').normalize('NFKC')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200B}-\u{200D}\u{2060}\u{E0000}-\u{E007F}\u{1F3FB}-\u{1F3FF}]/gu, ' ')
    .replace(/[|•·~★☆✦✧♛♚⚡⚣]+/g, ' ').replace(/\s+([,.!])/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 60);
}
// A name worth asking the model about: empty, one word (a person's first name or the bare handle), all lowercase or ALL CAPS
export function nameNeedsHelp(name: string, handle: string) {
  const letters = name.replace(/[^A-Za-z]/g, '');
  return name.length < 3 || !/\s/.test(name) || !letters || letters === letters.toLowerCase() || (letters === letters.toUpperCase() && letters.length > 4);
}
export const NAME_PROMPT = `You name an Instagram account for a public car-meet map: a car club, meet organiser, shop, track or venue.
Use the profile name when it is clearly the group's or business's name. If the profile name is empty, just the handle, or a person's first name, build the name from the handle by splitting it into words ("dreamersofdrift" → "Dreamers of Drift", "atx_tunerz_society" → "ATX Tunerz Society", "night_shift_cars_slurpees" → "Night Shift Cars & Slurpees").
Title Case. Keep common abbreviations in capitals (ATX, JDM, BMW, CCA, USA). No emojis, no decorative symbols, no "@".
Return ONLY JSON: {"name": "..."}`;

