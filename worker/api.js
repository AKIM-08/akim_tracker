// Sync API for 1% better (Cloudflare Worker, D1 database bound as DB). Routes, under /api/:
//   POST /api/login   { name, password } -> { token, name }
//   POST /api/logout  (signed in)        -> { ok }
//   POST /api/password (signed in) { current, next } -> { ok }  signs out the account's other devices
//   POST /api/verify (signed in) { password } -> { ok }  checks the password before a destructive action
//   GET  /api/state   (signed in)        -> { rev, data }  (rev 0, data null before the first save)
//   PUT  /api/state   (signed in) { rev, data, big } -> { rev }  409 if another device saved since `rev`
//                     big: true before a wipe, import or restore, so the replaced copy is always kept
//   GET  /api/backups (signed in)        -> { backups: [{ created, kind, habits, goals, tasks }] }
//   POST /api/backup  (signed in) { created } -> { data }
// Accounts are created with ./add-user.py; there is no sign-up.

const ITERATIONS = 100000; // PBKDF2-SHA256; must match add-user.py (100000 is the Workers maximum)
const MAX_FAILS = 8, LOCK_MS = 15 * 60 * 1000;
const MAX_BYTES = 1800000; // D1 rows are limited to about 2 MB
const KEEP = { daily: 30, before: 10 }; // backups kept per account

const enc = new TextEncoder();
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function pbkdf2(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: ITERATIONS }, key, 256));
}
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function login(request, env) {
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim().toLowerCase(), password = String(body.password || '');
  const user = await env.DB.prepare('SELECT name, salt, hash, fails, locked_until FROM users WHERE name = ?').bind(name).first();
  const now = Date.now();
  if (user && user.locked_until > now) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
  // Hash even for unknown names, so the response time doesn't reveal which names exist.
  const hash = await pbkdf2(password, user ? user.salt : '00'.repeat(16));
  if (!user || !sameText(hash, user.hash)) {
    if (user) {
      await env.DB.prepare('UPDATE users SET fails = fails + 1, locked_until = CASE WHEN fails + 1 >= ? THEN ? ELSE 0 END WHERE name = ?')
        .bind(MAX_FAILS, now + LOCK_MS, name).run();
    }
    return json({ error: 'Wrong name or password' }, 401);
  }
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET fails = 0, locked_until = 0 WHERE name = ?').bind(name),
    env.DB.prepare('INSERT INTO sessions (token_hash, name, created) VALUES (?, ?, ?)').bind(await sha256(token), name, now),
  ]);
  return json({ token, name });
}

// Checks a signed-in user's password. Returns an error Response, or null if it is right.
// Same lockout as sign-in, so a stolen session can't be used to guess the password.
async function checkPassword(env, name, password) {
  const user = await env.DB.prepare('SELECT salt, hash, locked_until FROM users WHERE name = ?').bind(name).first();
  const now = Date.now();
  if (!user) return json({ error: 'Please sign in again' }, 401);
  if (user.locked_until > now) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429);
  if (!sameText(await pbkdf2(password, user.salt), user.hash)) {
    await env.DB.prepare('UPDATE users SET fails = fails + 1, locked_until = CASE WHEN fails + 1 >= ? THEN ? ELSE 0 END WHERE name = ?')
      .bind(MAX_FAILS, now + LOCK_MS, name).run();
    return json({ error: 'The password is wrong' }, 403);
  }
  await env.DB.prepare('UPDATE users SET fails = 0, locked_until = 0 WHERE name = ?').bind(name).run();
  return null;
}

async function verifyPassword(request, env, name) {
  const body = await request.json().catch(() => ({}));
  return await checkPassword(env, name, String(body.password || '')) || json({ ok: true });
}

async function changePassword(request, env, name, tokenHash) {
  const body = await request.json().catch(() => ({}));
  const current = String(body.current || ''), next = String(body.next || '');
  if (next.length < 8) return json({ error: 'The new password needs at least 8 characters' }, 400);
  const bad = await checkPassword(env, name, current);
  if (bad) return bad.status === 403 ? json({ error: 'The current password is wrong' }, 403) : bad;
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET salt = ?, hash = ?, fails = 0, locked_until = 0 WHERE name = ?').bind(salt, await pbkdf2(next, salt), name),
    env.DB.prepare('DELETE FROM sessions WHERE name = ? AND token_hash != ?').bind(name, tokenHash),
  ]);
  return json({ ok: true });
}

// Keeps the saved copy that is about to be replaced: the first time each day, and whenever the change is
// big (the app says so, or the data shrinks by more than half). Empty trackers are not worth keeping.
function backupStatements(env, name, rev, newLength, big) {
  const now = Date.now(), today = now - now % 86400000, count = k => `COALESCE(json_array_length(data, '$.${k}'), 0)`;
  return [
    env.DB.prepare(`INSERT OR IGNORE INTO backups (name, created, kind, data)
      SELECT name, ?, CASE WHEN ? OR length(data) > ? THEN 'before' ELSE 'daily' END, data FROM state
      WHERE name = ? AND rev = ? AND ${['habits', 'goals', 'tasks', 'numbers', 'money.tx'].map(count).join(' + ')} > 0
        AND (? OR length(data) > ? OR NOT EXISTS (SELECT 1 FROM backups WHERE name = ? AND kind = 'daily' AND created >= ?))`)
      .bind(now, big, newLength * 2, name, rev, big, newLength * 2, name, today),
    ...Object.entries(KEEP).map(([kind, n]) => env.DB.prepare(`DELETE FROM backups WHERE name = ? AND kind = ? AND created NOT IN
      (SELECT created FROM backups WHERE name = ? AND kind = ? ORDER BY created DESC LIMIT ?)`).bind(name, kind, name, kind, n)),
  ];
}

export async function handleApi(request, env, route) {
  const method = request.method;
  try {
    if (route === 'login' && method === 'POST') return await login(request, env);

    const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
    const tokenHash = m && await sha256(m[1]);
    const session = tokenHash && await env.DB.prepare('SELECT name FROM sessions WHERE token_hash = ?').bind(tokenHash).first();
    if (!session) return json({ error: 'Please sign in again' }, 401);
    const name = session.name;

    if (route === 'logout' && method === 'POST') {
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
      return json({ ok: true });
    }
    if (route === 'password' && method === 'POST') return await changePassword(request, env, name, tokenHash);
    if (route === 'verify' && method === 'POST') return await verifyPassword(request, env, name);
    if (route === 'state' && method === 'GET') {
      const row = await env.DB.prepare('SELECT rev, data FROM state WHERE name = ?').bind(name).first();
      return json(row ? { rev: row.rev, data: JSON.parse(row.data) } : { rev: 0, data: null });
    }
    if (route === 'state' && method === 'PUT') {
      const body = await request.json().catch(() => null);
      if (!body || !Number.isInteger(body.rev) || body.rev < 0 || !body.data || typeof body.data !== 'object') return json({ error: 'Bad request' }, 400);
      const data = JSON.stringify(body.data);
      if (data.length > MAX_BYTES) return json({ error: 'Too much data to save' }, 413);
      // Only saves if nobody else saved since body.rev (optimistic concurrency).
      // The backup is made in the same transaction, and only if this save goes through.
      const res = body.rev === 0
        ? await env.DB.prepare('INSERT OR IGNORE INTO state (name, rev, data, updated) VALUES (?, 1, ?, ?)').bind(name, data, Date.now()).run()
        : (await env.DB.batch([
            ...backupStatements(env, name, body.rev, data.length, body.big === true ? 1 : 0),
            env.DB.prepare('UPDATE state SET rev = rev + 1, data = ?, updated = ? WHERE name = ? AND rev = ?').bind(data, Date.now(), name, body.rev),
          ])).pop();
      if (!res.meta.changes) return json({ error: 'Changed on another device' }, 409);
      return json({ rev: body.rev + 1 });
    }
    if (route === 'backups' && method === 'GET') {
      const rows = await env.DB.prepare(`SELECT created, kind, json_array_length(data, '$.habits') AS habits,
        json_array_length(data, '$.goals') AS goals, json_array_length(data, '$.tasks') AS tasks
        FROM backups WHERE name = ? ORDER BY created DESC`).bind(name).all();
      return json({ backups: rows.results });
    }
    if (route === 'backup' && method === 'POST') {
      const body = await request.json().catch(() => null);
      const row = await env.DB.prepare('SELECT data FROM backups WHERE name = ? AND created = ?').bind(name, Number(body?.created) || 0).first();
      return row ? json({ data: JSON.parse(row.data) }) : json({ error: 'That backup is no longer there' }, 404);
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'Server error' }, 500);
  }
}
