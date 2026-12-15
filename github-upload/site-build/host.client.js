// /host/ — host tools on the website (Dec 12 2026). No library: Supabase Auth + RPC over fetch.
// Sign in with an emailed 6-digit code (Cloudflare Turnstile, same as the app) → claim your Instagram/TikTok page with a bio code
// (checked automatically by the verify-claim function) → see your meets, change a time or title, cancel or restore a date.
(function () {
  var SB = window.PM_SB, KEY = window.PM_KEY, TS = window.PM_TS, TZ = 'America/Chicago';
  var $ = function (s) { return document.querySelector(s); }, app = $('#host-app');
  var S = { sess: null, email: '', step: 'email', data: null, claim: null, edit: null, busy: false, msg: '', err: false, stats: {}, adding: false, post: null };
  try { S.sess = JSON.parse(localStorage.getItem('pm-host') || 'null'); } catch (e) {}
  var qh = (new URLSearchParams(location.search).get('h') || '').replace(/^@/, '').slice(0, 60);

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function save() { try { S.sess ? localStorage.setItem('pm-host', JSON.stringify(S.sess)) : localStorage.removeItem('pm-host'); } catch (e) {} }
  function say(m, err) { S.msg = m || ''; S.err = !!err; render(); }
  // A field-level error: show the message, mark the field invalid and point it at the message, then focus it so a screen reader reads both
  function bad(sel, m) { say(m, true); var el = $(sel); if (!el) return; el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', 'host-msg'); el.focus();
    el.addEventListener('input', function f() { el.setAttribute('aria-invalid', 'false'); el.removeAttribute('aria-describedby'); el.removeEventListener('input', f); }); }
  function fmt(d, o) { return new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: TZ }, o)).format(new Date(d)); }
  function ymd(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(d)); }
  function hm(d) { return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d)); }
  // A Central-time date + clock time → ISO with the right offset for that day (handles daylight saving)
  function ctISO(date, time) {
    var probe = new Date(date + 'T' + time + ':00Z');
    var off = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' }).formatToParts(probe).filter(function (p) { return p.type === 'timeZoneName'; })[0];
    var h = Number(String(off ? off.value : 'GMT-6').replace('GMT', '')) || -6;
    return date + 'T' + time + ':00' + (h < 0 ? '-' : '+') + String(Math.abs(h)).padStart(2, '0') + ':00';
  }

  async function api(path, body, auth) {
    var h = { apikey: KEY, 'Content-Type': 'application/json' };
    if (auth) { await fresh(); if (!S.sess) throw new Error('signin'); h.Authorization = 'Bearer ' + S.sess.access; }
    else h.Authorization = 'Bearer ' + KEY;
    var r = await fetch(SB + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) });
    var j = null; try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && auth) { S.sess = null; save(); throw new Error('signin'); }
    if (!r.ok) { var m = (j && (j.msg || j.message || j.error_description || j.error)) || ('HTTP ' + r.status); var e2 = new Error(m); e2.body = j; e2.status = r.status; throw e2; }
    return j;
  }
  async function fresh() {
    if (!S.sess || Date.now() < S.sess.exp - 60000) return;
    try { var j = await api('/auth/v1/token?grant_type=refresh_token', { refresh_token: S.sess.refresh }); S.sess = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000, email: S.sess.email }; }
    catch (e) { S.sess = null; }
    save();
  }
  function rpc(fn, args) { return api('/rest/v1/rpc/' + fn, args || {}, true); }

  // Cloudflare Turnstile: a fresh token for each sign-in request; the widget only shows if Cloudflare wants a tap
  var tsId = null;
  function captcha() {
    if (!TS) return Promise.resolve(undefined);
    return new Promise(function (res) {
      function go() {
        var box = $('#host-ts'); if (tsId != null) { try { window.turnstile.remove(tsId); } catch (e) {} }
        tsId = window.turnstile.render(box, { sitekey: TS, appearance: 'interaction-only', callback: function (t) { res(t); }, 'error-callback': function () { res(null); }, 'timeout-callback': function () { res(null); } });
      }
      if (window.turnstile) return go();
      var s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
      s.onload = go; s.onerror = function () { res(null); }; document.head.appendChild(s);
    });
  }

  async function sendCode(e) {
    e.preventDefault(); if (S.busy) return;
    var email = ($('#h-email').value || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad('#h-email', 'Enter a valid email address.');
    S.busy = true; S.email = email; say('Sending…');
    try {
      try { var g = await api('/rest/v1/rpc/auth_code_gate', { p_target: email }); if (g && g.ok === false) { S.busy = false; return say('Please wait ' + (g.wait || 60) + ' seconds before asking for another code.', true); } } catch (x) {}
      var t = await captcha(); if (t === null) { S.busy = false; return say('Couldn’t confirm you’re a person. Check your connection and try again.', true); }
      await api('/auth/v1/otp', { email: email, create_user: true, gotrue_meta_security: t ? { captcha_token: t } : undefined });
      S.busy = false; S.step = 'code'; say('We sent a 6-digit code to ' + email + '. It can take a minute.');
      setTimeout(function () { var c = $('#h-code'); c && c.focus(); }, 30);
    } catch (x) { S.busy = false; say(/rate|seconds/i.test(x.message) ? 'Too many tries. Wait a minute and try again.' : 'Couldn’t send the code: ' + x.message, true); }
  }
  async function verify(e) {
    e.preventDefault(); if (S.busy) return;
    var token = ($('#h-code').value || '').replace(/\D/g, '');
    if (token.length < 6) return bad('#h-code', 'Enter the 6-digit code from the email.');
    S.busy = true; say('Signing in…');
    try {
      var j = await api('/auth/v1/verify', { type: 'email', email: S.email, token: token });
      S.sess = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000, email: S.email }; save();
      S.busy = false; S.msg = ''; await load();
    } catch (x) { S.busy = false; say(/expired|invalid/i.test(x.message) ? 'That code is wrong or has expired. Try again or send a new one.' : x.message, true); }
  }
  async function load() {
    try { S.data = await rpc('host_my_meets'); S.claim = (S.data && S.data.claims && S.data.claims[0]) || S.claim;
      if (S.data && S.data.pages && S.data.pages.length) { try { S.stats = (await rpc('host_stats')) || {}; } catch (x) { S.stats = {}; }
        try { S.prefs = (await rpc('host_prefs')) || { emails: true }; } catch (x) { S.prefs = { emails: true }; } } }
    catch (x) { if (x.message === 'signin') { S.step = 'email'; S.data = null; } else say('Couldn’t load your pages: ' + x.message, true); }
    render();
  }
  async function startClaim(e) {
    e.preventDefault(); if (S.busy) return;
    var plat = $('#h-plat').value, handle = ($('#h-handle').value || '').trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9._-]{2,60}$/.test(handle)) return bad('#h-handle', 'Enter the page name, like @yourcrew.');
    S.busy = true; say('Starting…');
    try { var c = await rpc('start_claim', { p_meet: null, p_platform: plat, p_handle: handle }); S.busy = false; S.claim = c; S.msg = ''; if (c.status === 'verified') return load(); render(); }
    catch (x) {
      S.busy = false; var m = (x.body && (x.body.hint || x.body.message)) || x.message;
      say(/already_claimed/.test(m) ? 'Someone already runs this page on PetrolMeets. Email info@petrolmeets.com if that’s wrong.' : /bad_handle/.test(m) ? 'Enter the page name, like @yourcrew.' : 'Couldn’t start the claim: ' + m, true);
    }
  }
  async function checkBio() {
    if (S.busy || !S.claim) return; S.busy = true; say('Checking your bio…');
    try {
      await fresh();
      var r = await fetch(SB + '/functions/v1/verify-claim', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + S.sess.access, 'Content-Type': 'application/json' }, body: JSON.stringify({ claim_id: S.claim.id }) });
      var d = null; try { d = await r.json(); } catch (x) {}
      S.busy = false;
      if (d && d.verified) { S.claim = null; say('You’re verified. You can take the code out of your bio now.'); return load(); }
      var E = { wait: 'Give it ' + ((d && d.wait) || 45) + ' seconds, then check again. Instagram can take a moment to update.', too_many: 'Too many checks. Email info@petrolmeets.com and we’ll verify you by hand.',
        expired: 'This code expired. Start the claim again for a new one.', no_profile: 'We couldn’t find that profile. Is it public and spelled right?', manual: 'Facebook pages are verified by hand: message the code to us from your page.' };
      say(d && d.error ? (E[d.error] || 'Couldn’t check: ' + d.error) : 'The code isn’t in your bio yet. Save your bio with ' + S.claim.code + ' in it, then check again.' + (d && d.left != null ? ' (' + d.left + ' checks left)' : ''), true);
    } catch (x) { S.busy = false; say('Couldn’t check: ' + x.message, true); }
  }
  async function saveEdit(e) {
    e.preventDefault(); if (S.busy) return;
    var m = S.edit, d = $('#e-date').value, st = $('#e-start').value, en = $('#e-end').value, title = $('#e-title').value.trim(), fee = $('#e-fee').value.trim();
    if (!d || !st) return bad(d ? '#e-start' : '#e-date', 'Pick a date and a start time.');
    var starts = ctISO(d, st), ends = en ? ctISO(en < st ? ymd(new Date(Date.parse(d + 'T12:00:00Z') + 864e5)) : d, en) : '';
    S.busy = true; say('Saving…');
    try {
      var r = await rpc('host_edit_meet', { p_meet: m.id, p: { title: title, starts_at: starts, ends_at: ends, entry_fee: fee } });
      S.busy = false;
      var E = { ok: '', locked: 'This meet can’t be edited anymore.', forbidden: 'This isn’t one of your meets.', not_live: 'Only live meets can be edited.', title: 'The title needs 3 to 120 characters.',
        time: 'That start time doesn’t work. Pick a time from now up to a year out.', end: 'The end time must be after the start, and within 24 hours.', blocked: 'That text isn’t allowed. Try different wording.' };
      if (r !== 'ok') return r === 'title' ? bad('#e-title', E[r]) : r === 'time' ? bad('#e-start', E[r]) : r === 'end' ? bad('#e-end', E[r]) : say(E[r] || 'Couldn’t save (' + r + ').', true);
      var about = ($('#e-about') ? $('#e-about').value : '').trim();
      if (about !== (m.about || '').trim()) {
        var ra = await rpc('set_meet_about', { p_meet: m.id, p_text: about });
        if (ra !== 'ok') return bad('#e-about', ra === 'too_long' ? 'Keep the description under 400 characters.' : ra === 'bad_words' ? 'That description has words we can’t post. Try different wording.' : 'The details saved, but the description didn’t (' + ra + ').');
      }
      S.edit = null; say('Saved. The meet page and the map update in a few minutes.'); load();
    } catch (x) { S.busy = false; say('Couldn’t save: ' + x.message, true); }
  }
  async function saveHu(e, down) {
    if (e) e.preventDefault(); if (S.busy || !S.hu) return;
    var m = S.hu, text = down ? '' : ($('#hu-text').value || '').trim();
    if (!down && !text) return bad('#hu-text', 'Write the heads up first, or choose Not now.');
    S.busy = true; say(down ? 'Taking it down…' : 'Posting…');
    try {
      var r = await rpc('set_meet_headsup', { p_meet: m.id, p_text: text });
      S.busy = false;
      if (r !== 'ok') return r === 'too_long' ? bad('#hu-text', 'Keep it under 280 characters.') : r === 'bad_words' ? bad('#hu-text', 'That has words we can’t post. Try different wording.') : say(r === 'forbidden' ? 'This isn’t one of your meets.' : 'Couldn’t save (' + r + ').', true);
      S.hu = null; say(down ? 'Taken down.' : 'Posted. It’s at the top of the meet page in the app now, and on the website within a few minutes. Drivers going get a notification.'); load();
    } catch (x) { S.busy = false; say('Couldn’t save: ' + x.message, true); }
  }
  async function setStatus(m, action) {
    if (S.busy) return;
    if (action === 'cancel' && !(await ask('Cancel “' + m.title + '” on ' + fmt(m.starts_at, { weekday: 'long', month: 'long', day: 'numeric' }) + '?', 'It stays on the map marked as cancelled so people know. You can put it back on later.', 'Cancel this date', 'Keep it'))) return;
    S.busy = true; say(action === 'cancel' ? 'Cancelling…' : 'Restoring…');
    try {
      var r = await rpc('host_set_meet_status', { p_meet: m.id, p_action: action, p_series: false });
      S.busy = false;
      if (r !== 'ok') return say(r === 'past' ? 'That date has passed.' : 'Couldn’t update (' + r + ').', true);
      say(action === 'cancel' ? 'Cancelled. People who saved it get told.' : 'Back on.'); load();
    } catch (x) { S.busy = false; say('Couldn’t update: ' + x.message, true); }
  }
  // Confirm in a modal <dialog>: Esc and the phone's back gesture close it, focus returns to the button that opened it
  function ask(title, body, yes, no) {
    return new Promise(function (res) {
      var d = document.createElement('dialog'), back = document.activeElement; d.className = 'hdlg'; d.setAttribute('aria-labelledby', 'hdlg-t');
      d.innerHTML = '<h2 id="hdlg-t" style="margin-top:0">' + esc(title) + '</h2><p>' + esc(body) + '</p><div class="hrow"><button class="btn" type="button" value="yes">' + esc(yes) + '</button><button class="btn line" type="button" value="no">' + esc(no) + '</button></div>';
      d.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) d.close(b.value); });
      d.addEventListener('close', function () { var ok = d.returnValue === 'yes'; d.remove(); if (back && back.focus) back.focus(); res(ok); });
      document.body.appendChild(d); d.showModal(); d.querySelector('[value=no]').focus();
    });
  }
  // Post a meet (verified hosts): the bot checks it like any post (place, duplicates, safety) and puts it live when it passes
  async function addMeet(e) {
    e.preventDefault(); if (S.busy) return;
    var v = function (id) { var el = $(id); return el ? el.value.trim() : ''; };
    var f = { crew_id: v('#a-page') || null, title: v('#a-title'), kind: v('#a-kind'), date: v('#a-date'), start: v('#a-start'), end: v('#a-end'), venue: v('#a-venue'), address: v('#a-address'), city: v('#a-city'), entry: v('#a-entry'), link: v('#a-link') };
    if (f.title.length < 3) return bad('#a-title', 'Give the meet a name (3 to 120 characters).');
    if (!f.date) return bad('#a-date', 'Pick the date.');
    if (!f.start) return bad('#a-start', 'Pick a start time.');
    if (f.venue.length < 2) return bad('#a-venue', 'Add where it is: the business or place name.');
    if (f.link && !/^https:\/\//.test(f.link)) return bad('#a-link', 'The link needs to start with https://');
    S.busy = true; say('Sending…');
    try {
      var r = await rpc('host_post_meet', { p: f }); S.busy = false;
      if (r && r.error) {
        var E = { title: ['#a-title', 'Give the meet a name (3 to 120 characters).'], date: ['#a-date', 'Pick a date from today up to a year out.'], start: ['#a-start', 'Pick a start time.'], end: ['#a-end', 'That end time doesn’t work.'],
          venue: ['#a-venue', 'Add where it is: the business or place name.'], entry: ['#a-entry', 'Keep the entry note short (60 characters).'], link: ['#a-link', 'The link needs to start with https://'], blocked: ['#a-title', 'That text isn’t allowed. Try different wording.'] };
        if (E[r.error]) return bad(E[r.error][0], E[r.error][1]);
        return say(r.error === 'rate' ? 'That’s a lot of meets for one day. Email info@petrolmeets.com and we’ll help.' : r.error === 'not_host' || r.error === 'forbidden' ? 'Claim your page first, then you can add meets.' : 'Couldn’t send it (' + r.error + ').', true);
      }
      S.adding = false; S.post = { id: r.id, state: 'checking', title: f.title }; say(''); watchPost(0);
    } catch (x) { S.busy = false; say('Couldn’t send it: ' + x.message, true); }
  }
  async function watchPost(n) {
    if (!S.post) return;
    try { var st = await rpc('host_post_status', { p_id: S.post.id }); if (st) { S.post.state = st.state; S.post.slug = st.slug; S.post.reason = st.reason; } } catch (x) {}
    render();
    if (S.post.state === 'checking' && n < 20) return setTimeout(function () { watchPost(n + 1); }, 4000);
    if (S.post.state !== 'checking') load();
  }
  async function signOut() {
    try { if (S.sess) await fetch(SB + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + S.sess.access } }); } catch (e) {}
    S.sess = null; S.data = null; S.claim = null; S.step = 'email'; save(); say('Signed out.');
  }

  function render() {
    var h = '';
    var msg = '<p id="host-msg" role="status" aria-live="polite" class="' + (S.err ? 'herr' : 'mute') + '" style="min-height:24px;margin:12px 0 0">' + esc(S.msg) + '</p>';
    if (!S.sess) {
      h += S.step === 'code'
        ? '<form id="f-code" class="hcard" novalidate><label for="h-code"><b>Enter the code</b></label><input id="h-code" name="code" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="done" maxlength="8" placeholder="6-digit code" required aria-invalid="false">'
          + '<div class="hrow"><button class="btn" type="submit"' + (S.busy ? ' disabled' : '') + '>Sign in</button><button class="btn line" type="button" id="b-back">Use a different email</button></div></form>'
        : '<form id="f-email" class="hcard" novalidate><label for="h-email"><b>Your email</b></label><input id="h-email" name="email" type="email" autocomplete="username" spellcheck="false" enterkeyhint="send" placeholder="you@example.com" required aria-invalid="false" value="' + esc(S.email) + '">'
          + '<p class="mute" style="font-size:15px;margin:6px 0 0">We’ll email you a 6-digit code. No password. New here? This makes your account.</p>'
          + '<div class="hrow"><button class="btn" type="submit"' + (S.busy ? ' disabled' : '') + '>Email me a code</button></div></form>';
      app.innerHTML = h + msg + '<div id="host-ts"></div>';
      var fe = $('#f-email'); if (fe) fe.addEventListener('submit', sendCode);
      var fc = $('#f-code'); if (fc) fc.addEventListener('submit', verify);
      var bb = $('#b-back'); if (bb) bb.addEventListener('click', function () { S.step = 'email'; say(''); });
      return;
    }
    var d = S.data || { pages: [], meets: [], claims: [] };
    h += '<p class="mute" style="margin:0 0 18px">Signed in as <b>' + esc(S.sess.email || '') + '</b> · <button class="linkbtn" type="button" id="b-out">Sign out</button></p>';
    if (d.pages.length) h += '<p style="margin:0 0 8px">Your pages: ' + d.pages.map(function (p) { return '<a href="/hosts/' + esc(String(p.handle).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) + '/">@' + esc(p.handle) + '</a>' + (p.status === 'promoter' ? ' ★' : ' ✓'); }).join(', ') + '</p>';
    // Claim
    if (S.claim && S.claim.status === 'pending') {
      var fb = S.claim.method === 'facebook';
      h += '<section class="hcard"><h2 style="margin-top:0">Verify @' + esc(S.claim.handle) + '</h2>'
        + '<p>Your code is</p><p class="hcode" aria-label="Your code">' + esc(S.claim.code) + '</p>'
        + (fb ? '<p>Send this code to us from your Facebook page in a message to <a href="https://www.facebook.com/messages/t/petrolmeets" rel="noopener">PetrolMeets</a>, or email it from an address on your page to <a href="mailto:info@petrolmeets.com?subject=' + encodeURIComponent('Verify @' + S.claim.handle + ' ' + S.claim.code) + '">info@petrolmeets.com</a>. We’ll confirm within a day.</p>'
             : '<ol style="padding-left:22px"><li>Add <b>' + esc(S.claim.code) + '</b> anywhere in your ' + (S.claim.platform === 'TT' ? 'TikTok' : 'Instagram') + ' bio and save it.</li><li>Tap <b>Check my bio</b>. It takes a few seconds.</li><li>Once you’re verified, take the code out.</li></ol>'
               + '<div class="hrow"><button class="btn" type="button" id="b-check"' + (S.busy ? ' disabled' : '') + '>Check my bio</button><button class="btn line" type="button" id="b-copy">Copy the code</button></div>')
        + '</section>';
    } else {
      h += '<details class="hcard"' + (d.pages.length ? '' : ' open') + '><summary><b>' + (d.pages.length ? 'Claim another page' : 'Claim your page') + '</b></summary>'
        + '<form id="f-claim" novalidate style="margin-top:12px"><label for="h-plat">Where you post</label><select id="h-plat"><option value="IG">Instagram</option><option value="TT">TikTok</option><option value="FB">Facebook</option></select>'
        + '<label for="h-handle" style="margin-top:12px">Your page name</label><input id="h-handle" name="handle" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="@yourcrew" aria-invalid="false" value="' + esc(qh) + '">'
        + '<div class="hrow"><button class="btn" type="submit"' + (S.busy ? ' disabled' : '') + '>Get my code</button></div></form></details>';
    }
    // Meets
    if (d.pages.length) {
      var now = Date.now(), up = d.meets.filter(function (m) { return Date.parse(m.ends_at || m.starts_at) > now - 3 * 36e5; }), past = d.meets.filter(function (m) { return up.indexOf(m) < 0; });
      if (S.post) {
        var P = S.post, T = { checking: ['Checking “' + P.title + '”…', 'The bot is placing it on the map and checking it. This takes under a minute.'],
          live: ['“' + P.title + '” is live', 'It’s on the map now.'], merged: ['Updated your listing', P.reason || 'It matched a meet already on the map, so we updated that one.'],
          review: ['We’ll take a quick look', 'The bot couldn’t confirm everything on its own, so a person will check it, usually within a day. ' + (P.reason ? '(' + P.reason.replace(/^Needs you: /, '') + ')' : '')],
          closed: ['We couldn’t add it', (P.reason || '').replace(/^Closed by the bot: /, '') + ' Questions: info@petrolmeets.com.'] }[P.state] || ['Sent', ''];
        h += '<section class="hcard" role="status" aria-live="polite"><h2 style="margin-top:0">' + esc(T[0]) + '</h2><p>' + esc(T[1]) + '</p>'
          + (P.slug ? '<p><a class="btn" href="/meets/' + esc(P.slug) + '/">See the meet page</a></p>' : '') + (P.state !== 'checking' ? '<button class="linkbtn" type="button" id="b-post-ok">Close</button>' : '') + '</section>';
      }
      h += '<h2>Your meets</h2>' + (up.length ? '<ul class="list">' + up.map(function (m) { return card(m, false); }).join('') + '</ul>' : '<p class="mute">Nothing coming up. Meets you post on Instagram show up here after the nightly check, or add one below.</p>')
        + (S.adding ? addForm(d.pages) : '<p><button class="btn" type="button" id="b-add">Add a meet</button></p>')
        + '<h2>Emails</h2><div class="hcard"><label class="hcheck"><input type="checkbox" id="h-emails"' + (!S.prefs || S.prefs.emails !== false ? ' checked' : '') + '> <span>Email me when PetrolMeets lists one of my meets, or sees a post with a different time or place than my listing</span></label></div>'
        + (past.length ? '<h2>Recent</h2><ul class="list">' + past.map(function (m) { return card(m, true); }).join('') + '</ul>' : '');
    }
    app.innerHTML = h + msg;
    var x;
    if ((x = $('#b-out'))) x.addEventListener('click', signOut);
    if ((x = $('#b-add'))) x.addEventListener('click', function () { S.adding = true; S.msg = ''; render(); var t = $('#a-title'); t && t.focus(); });
    if ((x = $('#f-add'))) { x.addEventListener('submit', addMeet); $('#a-cancel').addEventListener('click', function () { S.adding = false; say(''); }); }
    if ((x = $('#h-emails'))) x.addEventListener('change', async function (e) { var on = e.target.checked; try { await rpc('host_set_emails', { p_on: on }); S.prefs = { emails: on }; say(on ? 'Emails on.' : 'Emails off. You can turn them back on here any time.'); } catch (y) { e.target.checked = !on; say('Couldn’t save that: ' + y.message, true); } });
    if ((x = $('#b-post-ok'))) x.addEventListener('click', function () { S.post = null; render(); });
    if ((x = $('#f-claim'))) x.addEventListener('submit', startClaim);
    if ((x = $('#b-check'))) x.addEventListener('click', checkBio);
    if ((x = $('#b-copy'))) x.addEventListener('click', function () { try { navigator.clipboard.writeText(S.claim.code); say('Copied ' + S.claim.code + '.'); } catch (e) { say('Copy failed. The code is ' + S.claim.code + '.'); } });
    if ((x = $('#f-hu'))) { x.addEventListener('submit', function (e) { saveHu(e, false); }); if ($('#hu-down')) $('#hu-down').addEventListener('click', function () { saveHu(null, true); }); $('#hu-cancel').addEventListener('click', function () { S.hu = null; say(''); render(); }); setTimeout(function () { var t = $('#hu-text'); t && t.focus(); }, 30); }
    if ((x = $('#f-edit'))) { x.addEventListener('submit', saveEdit); $('#e-cancel').addEventListener('click', function () { S.edit = null; say(''); }); setTimeout(function () { var t = $('#e-date'); t && t.focus(); }, 30); }
    document.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = d.meets.filter(function (z) { return z.id === b.getAttribute('data-id'); })[0]; if (!m) return;
        var a = b.getAttribute('data-act');
        if (a === 'edit') { S.edit = m; S.hu = null; S.msg = ''; render(); } else if (a === 'hu') { S.hu = m; S.edit = null; S.msg = ''; render(); } else setStatus(m, a);
      });
    });
  }
  function addForm(pages) {
    var today = ymd(new Date());
    return '<form id="f-add" class="hcard hedit" novalidate><h2 style="margin-top:0">Add a meet</h2>'
      + (pages.length > 1 ? '<label for="a-page">Page</label><select id="a-page">' + pages.map(function (p) { return '<option value="' + esc(p.id || '') + '">@' + esc(p.handle) + '</option>'; }).join('') + '</select>' : '')
      + '<label for="a-title">Name of the meet</label><input id="a-title" maxlength="120" placeholder="Cars and Coffee at the Shop" aria-invalid="false" required>'
      + '<label for="a-kind">Kind</label><select id="a-kind"><option value="meet">Meet / cars and coffee</option><option value="drive">Drive / cruise</option><option value="event">Show / event</option></select>'
      + '<div class="hgrid"><div><label for="a-date">Date</label><input id="a-date" type="date" min="' + today + '" aria-invalid="false" required></div><div><label for="a-start">Starts</label><input id="a-start" type="time" aria-invalid="false" required></div><div><label for="a-end">Ends (optional)</label><input id="a-end" type="time" aria-invalid="false"></div></div>'
      + '<label for="a-venue">Where (business or place name)</label><input id="a-venue" maxlength="200" placeholder="Next Level Ceramic" autocomplete="off" aria-invalid="false" required>'
      + '<label for="a-address">Street address (helps us pin it right)</label><input id="a-address" maxlength="200" placeholder="1234 Main St" autocomplete="off">'
      + '<label for="a-city">City</label><input id="a-city" maxlength="60" placeholder="Round Rock" autocomplete="address-level2">'
      + '<label for="a-entry">Entry (optional)</label><input id="a-entry" maxlength="60" placeholder="Free, $10 show car…" aria-invalid="false">'
      + '<label for="a-link">Link to your post or event page (optional)</label><input id="a-link" type="url" maxlength="500" placeholder="https://www.instagram.com/p/…" aria-invalid="false">'
      + '<p class="mute" style="font-size:15px;margin:10px 0 0">Times are Central. The bot checks the place and that it isn’t already listed, then puts it on the map, usually within a minute.</p>'
      + '<div class="hrow"><button class="btn" type="submit"' + (S.busy ? ' disabled' : '') + '>Post it</button><button class="btn line" type="button" id="a-cancel">Not now</button></div></form>';
  }
  function statLine(m) {
    var t = S.stats && S.stats[m.id]; if (!t) return '';
    var bits = [[t.views, 'looked', 'looked'], [t.directions, 'got directions', 'got directions'], [t.calendar, 'added it to a calendar', 'added it to a calendar'], [t.going, 'going', 'going']]
      .filter(function (b) { return b[0] > 0; }).map(function (b) { return '<b>' + b[0] + '</b> ' + (b[0] === 1 && b[1] === 'looked' ? 'person looked' : b[0] === 1 ? b[1] : (b[1] === 'looked' ? 'people looked' : b[1])); });
    return '<p class="hstat">' + (bits.length ? bits.join(' · ') : 'No views yet. Share the meet page to get it seen.') + '</p>';
  }
  function card(m, past) {
    var cancelled = m.status === 'cancelled', editing = S.edit && S.edit.id === m.id, huing = S.hu && S.hu.id === m.id;
    var when = fmt(m.starts_at, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + fmt(m.starts_at, { hour: 'numeric', minute: '2-digit' }) + (m.ends_at ? '–' + fmt(m.ends_at, { hour: 'numeric', minute: '2-digit' }) : '');
    var h = '<li class="card hmeet"><span class="k">' + esc(when) + (cancelled ? ' · Cancelled' : '') + (m.series ? ' · Repeats' : '') + '</span>'
      + '<div class="t"><a href="/meets/' + esc(m.slug) + '/">' + esc(m.title) + '</a></div><span class="mute">' + esc(m.venue || '') + (m.entry_fee ? ' · ' + esc(m.entry_fee) : '') + '</span>' + (m.about ? '<p class="habout">' + esc(m.about) + '</p>' : '') + statLine(m)
      + (m.headsup && !past ? '<div class="hhu"><b>Heads up, live on the meet page</b>' + esc(m.headsup) + '</div>' : '');
    if (!past && !editing && !huing) h += '<div class="hrow">' + (cancelled ? '<button class="btn line" type="button" data-act="restore" data-id="' + m.id + '">Put it back on</button>'
        : '<button class="btn line" type="button" data-act="hu" data-id="' + m.id + '">' + (m.headsup ? 'Change the heads up' : 'Post a heads up') + '</button><button class="btn line" type="button" data-act="edit" data-id="' + m.id + '">Edit time or details</button><button class="btn line" type="button" data-act="cancel" data-id="' + m.id + '">Cancel this date</button>') + '</div>';
    if (huing) h += '<form id="f-hu" novalidate class="hedit"><label for="hu-text">Heads up for everyone coming</label>'
      + '<textarea id="hu-text" maxlength="280" aria-invalid="false" placeholder="Back lot is open tonight. Come in off Menchaca, not the main drive.">' + esc(m.headsup || '') + '</textarea>'
      + '<p class="mute" style="font-size:15px;margin:8px 0 0">Shows at the top of the meet page for anyone who opens it. Drivers who tapped Going get a notification. Up to 280 characters.</p>'
      + '<div class="hrow"><button class="btn" type="submit">' + (m.headsup ? 'Update it' : 'Post it') + '</button>' + (m.headsup ? '<button class="btn line" type="button" id="hu-down">Take it down</button>' : '') + '<button class="btn line" type="button" id="hu-cancel">Not now</button></div></form>';
    if (editing) h += '<form id="f-edit" novalidate class="hedit"><label for="e-title">Title</label><input id="e-title" maxlength="120" value="' + esc(m.title) + '">'
      + '<div class="hgrid"><div><label for="e-date">Date</label><input id="e-date" type="date" value="' + ymd(m.starts_at) + '"></div><div><label for="e-start">Starts</label><input id="e-start" type="time" value="' + hm(m.starts_at) + '"></div><div><label for="e-end">Ends (optional)</label><input id="e-end" type="time" value="' + (m.ends_at ? hm(m.ends_at) : '') + '"></div></div>'
      + '<label for="e-fee">Entry (optional)</label><input id="e-fee" maxlength="60" placeholder="Free, $10 show car…" value="' + esc(m.entry_fee || '') + '">'
      + '<label for="e-about" style="margin-top:12px">About this meet (optional)</label><textarea id="e-about" maxlength="400" aria-invalid="false" placeholder="What to expect: the vibe, the cars, food, anything drivers should know.">' + esc(m.about || '') + '</textarea>'
      + '<p class="mute" style="font-size:15px;margin:8px 0 0">Times are Central. Need to change the place? Email <a href="mailto:info@petrolmeets.com?subject=' + encodeURIComponent('New place for ' + m.title) + '">info@petrolmeets.com</a>.</p>'
      + '<div class="hrow"><button class="btn" type="submit">Save changes</button><button class="btn line" type="button" id="e-cancel">Don’t change</button></div></form>';
    return h + '</li>';
  }

  if (S.sess) load(); else render();
})();
