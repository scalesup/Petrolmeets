// PetrolMeets · /api/home: everything the homepage needs in one cached response.
// The homepage used to make 4 Supabase calls per visit (meets, sponsors, posts, config). This function makes them
// once and Netlify's CDN keeps the answer for ~90 s (served slightly stale while it refreshes), so the database sees
// roughly one request every minute or two however many people visit. Public data only (same RPCs anyone can call).
const SB = 'https://mgzzwhbagkaevycuzuuz.supabase.co';
const KEY = 'sb_publishable_0uVcsppq6UV7Bj7aulIgIw_fai07dgC';   // publishable (public) key; RLS applies

const rpc = async (fn, body) => {
  const r = await fetch(SB + '/rest/v1/rpc/' + fn, {
    method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(fn + ' ' + r.status);
  return r.json();
};

export default async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method', { status: 405 });
  try {
    const [meets, sponsors, posts, config, full] = await Promise.all([
      rpc('web_meets', { p_days: 60 }), rpc('web_sponsors', { p_kind: 'site' }), rpc('web_posts', { p_limit: 3 }), rpc('web_config'),
      rpc('web_meets_build').catch(() => null),
    ]);
    if (!Array.isArray(meets)) throw new Error('meets shape');
    // Public meets: add the venue, street address and exact pin (already public on the /meets/ pages). Private meets stay area-only.
    if (Array.isArray(full)) {
      const by = new Map(full.map(x => [x.id, x]));
      for (const m of meets) { const f = by.get(m.id); if (f && !m.private && !f.private && f.address) { m.venue = f.venue; m.address = f.address; m.xlat = f.lat; m.xlng = f.lng; } }
    }
    return new Response(JSON.stringify({ at: new Date().toISOString(), meets, sponsors: sponsors || [], posts: posts || [], config: config || {} }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=30',
        'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=90, stale-while-revalidate=600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    console.error('home', String(e));
    // never cache a failure: the page falls back to asking Supabase directly
    return new Response(JSON.stringify({ error: 'unavailable' }), { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': 'no-store' } });
  }
};

export const config = { path: '/api/home' };
