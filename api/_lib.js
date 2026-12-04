// საერთო დამხმარე ფუნქციები API-სთვის. ფაილის სახელი "_"-ით იწყება, ამიტომ
// Vercel მას ცალკე endpoint-ად არ აქვეყნებს.
const crypto = require('crypto');

// ===== მოთხოვნის დამუშავება =====
function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) {
    try { return JSON.parse(req.body); } catch (e) { return null; }
  }
  return {};
}

// Vercel-ის მიერ დაყენებული IP (კლიენტი ვერ გააყალბებს)
function clientIp(req) {
  const h = req.headers || {};
  return String(h['x-real-ip'] || h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || 'unknown')
    .split(',')[0].trim() || 'unknown';
}

// მარტივი ლიმიტი მეხსიერებაში (თითოეულ ინსტანციაზე ცალკე — საუკეთესო ძალისხმევით)
function rateLimiter(limit, windowMs) {
  const hits = new Map();
  let lastSweep = Date.now();
  return {
    // ითვლის მცდელობას და აბრუნებს true-ს, თუ ლიმიტი გადაჭარბებულია
    hit(key) {
      const now = Date.now();
      if (now - lastSweep > windowMs) {
        for (const [k, arr] of hits) {
          const fresh = arr.filter(t => now - t < windowMs);
          if (fresh.length) hits.set(k, fresh); else hits.delete(k);
        }
        lastSweep = now;
      }
      const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
      arr.push(now);
      hits.set(key, arr);
      return arr.length > limit;
    },
    // მხოლოდ ამოწმებს, არ ითვლის
    blocked(key) {
      const now = Date.now();
      return (hits.get(key) || []).filter(t => now - t < windowMs).length >= limit;
    }
  };
}

const sameSecret = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

// საკონტროლო სიმბოლოების მოცილება და სიგრძის შეზღუდვა
const clean = (v, n) => String(v == null ? '' : v)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  .trim()
  .slice(0, n);

const escHtml = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ტელეფონის ნორმალიზაცია: ბოლო 9 ციფრი (995-ის გარეშე)
const phoneKey = p => String(p || '').replace(/\D/g, '').slice(-9);

// ფასის ტექსტიდან რიცხვი: "50₾-70₾" → 50 (პირველი რიცხვი, არა "5070")
function priceFromLabel(label, fallback) {
  const m = String(label || '').match(/\d+/);
  const n = m ? parseInt(m[0], 10) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

const ALLOWED_PRICE_LABELS = ['20₾', '35₾', '50₾', '60₾', '50₾-70₾'];
function normalizePriceLabel(label) {
  const s = String(label || '').replace(/\s+/g, '').replace(/GEL|ლარი|lari/gi, '₾');
  if (ALLOWED_PRICE_LABELS.includes(s)) return s;
  const n = priceFromLabel(s, 20);
  if (/-/.test(s) && n >= 50) return '50₾-70₾';
  if (n >= 60) return '60₾';
  if (n >= 50) return '50₾';
  if (n >= 35) return '35₾';
  return '20₾';
}

// შეკვეთის უნიკალური კოდი: FX-7K3QZ9 (32^6 ≈ 1 მილიარდი ვარიანტი)
function newOrderCode(prefix) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let s = '';
  for (const b of bytes) s += alphabet[b % 32];
  return `${prefix}-${s}`;
}
const ORDER_CODE_RE = /^(FX|VIP)-[A-Z0-9]{4,12}$/;

// ===== Supabase =====
const dbConfigured = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY);

// Supabase-ის გასაღების header-ები. ძველი გასაღები (eyJ...) არის JWT და
// Authorization-შიც იგზავნება; ახალი (sb_secret_...) — მხოლოდ apikey-ში.
function sbAuthHeaders() {
  const key = process.env.SUPABASE_SERVICE_KEY || '';
  return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

async function sb(path, opts = {}, timeoutMs = 8000) {
  const url = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(`${url}/rest/v1/${path}`, {
      ...opts,
      headers: { ...sbAuthHeaders(), 'Content-Type': 'application/json', ...(opts.headers || {}) },
      signal: ctl.signal
    });
  } finally { clearTimeout(t); }
}

async function sbJson(path, timeoutMs) {
  const r = await sb(path, { method: 'GET' }, timeoutMs);
  if (!r.ok) throw new Error('db ' + r.status);
  return r.json();
}

// ჩაწერა, რომელიც შეცდომისას კლიენტს არ აფერხებს
async function dbInsert(table, row) {
  if (!dbConfigured()) return false;
  try {
    const r = await sb(table, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }, 3000);
    return r.ok;
  } catch (e) { return false; }
}

async function getSetting(key) {
  const rows = await sbJson(`settings?select=value&key=eq.${encodeURIComponent(key)}&limit=1`, 4000);
  return rows.length ? rows[0].value : null;
}

async function setSetting(key, value) {
  const r = await sb('settings?on_conflict=key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key, value, updated_at: new Date().toISOString() })
  });
  if (!r.ok) throw new Error('db ' + r.status);
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: ctl.signal
    });
    return r.ok;
  } catch (e) { return false; }
  finally { clearTimeout(t); }
}

module.exports = {
  parseBody, clientIp, rateLimiter, sameSecret, clean, escHtml, phoneKey,
  priceFromLabel, normalizePriceLabel, ALLOWED_PRICE_LABELS, newOrderCode, ORDER_CODE_RE,
  dbConfigured, sbAuthHeaders, sb, sbJson, dbInsert, getSetting, setSetting, sendTelegram
};
