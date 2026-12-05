// დღიური ანგარიში Telegram-ში. Vercel Cron-ი ყოველ დღე იძახებს (იხ. vercel.json).
// გარემოს ცვლადები: CRON_SECRET (შენ მოიფიქრე გრძელი შემთხვევითი ტექსტი),
// SUPABASE_URL, SUPABASE_SERVICE_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
const crypto = require('crypto');
const { sbAuthHeaders } = require('./_lib');
const { sendWeeklyReport } = require('./_weekly');

const same = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

async function sbGet(path) {
  const url = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`${url}/rest/v1/${path}`, {
      headers: sbAuthHeaders(), signal: ctl.signal
    });
    if (!r.ok) throw new Error('db ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const money = rows => rows.filter(o => o.paid).reduce((s, o) => s + (Number(o.price) || 0), 0);

function buildMessage(queries24, queries7, orders24, orders7, openOrders, fb24 = [], fb7 = [], cancelled24) {
  const cancelled = cancelled24 !== undefined ? cancelled24 : orders24.filter(o => o.status === 'cancelled').length;
  const fail24 = queries24.filter(q => q.ai_ok === false).length;
  const counts = {};
  queries24.forEach(q => { if (q.title) counts[q.title] = (counts[q.title] || 0) + 1; });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const failedTexts = queries24.filter(q => q.ai_ok === false && q.query_text).slice(0, 3).map(q => '• ' + esc(String(q.query_text).slice(0, 80)));

  let m = '📊 <b>Fix Me — ბოლო 24 საათი</b>\n\n';
  m += `💬 კითხვები: <b>${queries24.length}</b>`;
  m += fail24 ? ` (⚠️ AI-მ ვერ უპასუხა: ${fail24})\n` : '\n';
  m += `📥 ახალი შეკვეთები: <b>${orders24.length}</b>\n`;
  m += `💰 გადახდილი (24სთ-ის შეკვეთებიდან): <b>${money(orders24)}₾</b>\n`;
  m += `⏳ ღია შეკვეთები სულ: <b>${openOrders}</b>\n`;
  if (cancelled) m += `❌ გაუქმებული (24სთ): <b>${cancelled}</b>\n`;
  const yes24 = fb24.filter(f => f.helped).length, no24 = fb24.length - yes24;
  if (fb24.length) m += `🙌 უფასო რჩევამ უშველა: <b>${yes24}</b> • ვერ უშველა: <b>${no24}</b>\n`;
  const notHelped = {};
  fb24.filter(f => !f.helped && f.title).forEach(f => { notHelped[f.title] = (notHelped[f.title] || 0) + 1; });
  const weak = Object.entries(notHelped).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (top.length) {
    m += '\n🔥 <b>ხშირი პრობლემები:</b>\n' + top.map(([t, n]) => `• ${esc(t.slice(0, 70))} (${n})`).join('\n') + '\n';
  }
  if (weak.length) m += '\n👎 <b>რჩევამ ვერ უშველა:</b>\n' + weak.map(([t, n]) => `• ${esc(t.slice(0, 70))} (${n})`).join('\n') + '\n';
  if (failedTexts.length) m += '\n⚠️ <b>AI-ს გაუჭირდა:</b>\n' + failedTexts.join('\n') + '\n';
  m += `\n📅 7 დღე: კითხვა ${queries7.length}, შეკვეთა ${orders7.length}, გადახდილი ${money(orders7)}₾`;
  if (fb7.length) m += `, რჩევამ უშველა ${fb7.filter(f => f.helped).length}/${fb7.length}`;
  return m;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!secret || !token || !chat || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
    return res.status(500).json({ error: 'not configured' });
  }
  const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!same(auth, secret)) return res.status(401).json({ error: 'unauthorized' });

  try {
    const now = Date.now();
        const d7 = new Date(now - 7 * 24 * 3600e3).toISOString();
    const [q7, o7, open, f7] = await Promise.all([
      sbGet(`queries?select=title,ai_ok,query_text,created_at&created_at=gte.${encodeURIComponent(d7)}&order=created_at.desc&limit=2000`),
      sbGet(`orders?select=order_code,price,paid,status,created_at&created_at=gte.${encodeURIComponent(d7)}&order=created_at.desc&limit=1000`),
      sbGet(`orders?select=order_code&status=in.(new,queued,in_progress,awaiting_payment)&limit=1000`),
      sbGet(`advice_feedback?select=helped,title,created_at&created_at=gte.${encodeURIComponent(d7)}&limit=2000`).catch(() => [])
    ]);
    // თარიღებს რიცხვებად ვადარებთ (ტექსტური შედარება სხვადასხვა ფორმატზე ცდება)
    const t1 = now - 24 * 3600e3;
    const q24 = q7.filter(q => Date.parse(q.created_at) >= t1);
    const o24 = o7.filter(o => Date.parse(o.created_at) >= t1);
    const f24 = f7.filter(f => Date.parse(f.created_at) >= t1);
    const text = buildMessage(q24, q7, o24, o7, open.length, f24, f7);
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true })
    });
    // კვირაობით (ცრონი 19:00 UTC = 23:00 თბილისი, კვირის ბოლოს) დამატებით — კვირის ანგარიში.
    // იგზავნება დღიურის შედეგისგან დამოუკიდებლად: ცრონი თავიდან არ ცდის, ამიტომ კვირის ანგარიში არ უნდა დაიკარგოს.
    let weekly = false;
    if (new Date(now).getUTCDay() === 0) weekly = await sendWeeklyReport(now).catch(() => false);
    if (!r.ok) return res.status(502).json({ error: 'telegram ' + r.status, weekly });
    return res.status(200).json({ ok: true, weekly });
  } catch (e) {
    return res.status(502).json({ error: 'failed' });
  }
};
module.exports.buildMessage = buildMessage;
