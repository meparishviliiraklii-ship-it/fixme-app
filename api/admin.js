// სპეციალისტის პანელის სერვერული ავტორიზაცია. გარემოს ცვლადები (Vercel):
//   ADMIN_PASSWORD       — შენი პაროლი (გრძელი, უნიკალური)
//   SUPABASE_URL, SUPABASE_SERVICE_KEY — უკვე დამატებულია
const crypto = require('crypto');

const fails = new Map();
const MAX_FAILS = 8, WINDOW_MS = 15 * 60 * 1000;
const blocked = ip => {
  const now = Date.now();
  return (fails.get(ip) || []).filter(t => now - t < WINDOW_MS).length >= MAX_FAILS;
};
const addFail = ip => {
  const now = Date.now();
  const arr = (fails.get(ip) || []).filter(t => now - t < WINDOW_MS);
  arr.push(now);
  fails.set(ip, arr);
};
const sameSecret = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

async function sb(path, opts) {
  const url = process.env.SUPABASE_URL.replace(/\/+$/, ''), key = process.env.SUPABASE_SERVICE_KEY;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    return await fetch(`${url}/rest/v1/${path}`, {
      ...opts,
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(opts && opts.headers) },
      signal: ctl.signal
    });
  } finally { clearTimeout(t); }
}

const STATUSES = ['new', 'queued', 'in_progress', 'completed'];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const pass = process.env.ADMIN_PASSWORD;
  if (!pass || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
    return res.status(500).json({ error: 'not configured' });
  }
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (blocked(ip)) return res.status(429).json({ error: 'too many attempts' });

  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  if (!sameSecret(b.password || '', pass)) {
    addFail(ip);
    return res.status(401).json({ error: 'wrong password' });
  }

  try {
    if (b.action === 'list') {
      const r = await sb('orders?select=*&order=created_at.desc&limit=300', { method: 'GET' });
      if (!r.ok) return res.status(502).json({ error: 'db ' + r.status });
      return res.status(200).json({ orders: await r.json() });
    }
    if (b.action === 'update') {
      const code = String(b.id || '').slice(0, 20);
      if (!/^[A-Za-z0-9-]+$/.test(code)) return res.status(400).json({ error: 'bad id' });
      const patch = {};
      if (b.status !== undefined) {
        if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'bad status' });
        patch.status = b.status;
      }
      if (b.paid !== undefined) patch.paid = !!b.paid;
      if (!Object.keys(patch).length) return res.status(400).json({ error: 'nothing to update' });
      const r = await sb(`orders?order_code=eq.${encodeURIComponent(code)}`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch)
      });
      if (!r.ok) return res.status(502).json({ error: 'db ' + r.status });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'bad action' });
  } catch (e) {
    return res.status(502).json({ error: 'request failed' });
  }
};
