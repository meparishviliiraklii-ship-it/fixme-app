// შეკვეთის გაგზავნა Telegram-ში. გარემოს ცვლადები (Vercel):
//   TELEGRAM_BOT_TOKEN — ბოტის token (BotFather)
//   TELEGRAM_CHAT_ID   — შენი chat ID (@userinfobot)
const hits = new Map();
const LIMIT = 8, WINDOW_MS = 60 * 60 * 1000;

function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > LIMIT;
}
// ===== Supabase ჩაწერა (არასავალდებულო: თუ ცვლადები არ არის, უბრალოდ გამოტოვებს) =====
async function dbInsert(table, row) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 3000);
  try {
    await fetch(`${url.replace(/\/+$/, '')}/rest/v1/${table}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
      signal: ctl.signal
    });
  } catch (e) { /* ბაზის შეცდომა არ უნდა აფერხებდეს კლიენტს */ }
  finally { clearTimeout(t); }
}

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return res.status(500).json({ error: 'Telegram not configured' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return res.status(429).json({ error: 'Too many requests' });

  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const phoneDigits = clean(b.phone, 30).replace(/\D/g, '');
  if (phoneDigits.length < 9) return res.status(400).json({ error: 'Bad phone' });

  const f = (label, v, n) => v ? `${label} ${esc(clean(v, n))}\n` : '';
  const text =
    `${b.isVip ? '👑 <b>VIP მოთხოვნა</b>' : '🔧 <b>ახალი შეკვეთა</b>'} <code>${esc(clean(b.id, 20))}</code>\n\n` +
    f('📱', b.device, 120) +
    f('🛠', b.caseTitle, 200) +
    f('💰', b.priceLabel, 20) +
    `📞 <code>${esc(clean(b.phone, 30))}</code>\n` +
    f('🔢 AnyDesk:', b.anydesk, 60) +
    f('💬', b.note, 400) +
    f('📝', b.techNote, 300);

  try {
    const dbJob = dbInsert('orders', {
      order_code: clean(b.id, 20), is_vip: !!b.isVip, phone: clean(b.phone, 30), device: clean(b.device, 120),
      case_title: clean(b.caseTitle, 200), price_label: clean(b.priceLabel, 20), anydesk: clean(b.anydesk, 60), note: clean(b.note, 400),
      tech_note: clean(b.techNote, 300), price: Math.max(0, Math.min(10000, parseInt(b.price, 10) || 0))
    });
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true })
    });
    await dbJob;
    if (!r.ok) return res.status(502).json({ error: 'Telegram error ' + r.status });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: 'Telegram request failed' });
  }
};
