// შეკვეთის მიღება: ინახება Supabase-ში და იგზავნება Telegram-ში.
// გარემოს ცვლადები (Vercel):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID — შეტყობინება შენთვის
//   SUPABASE_URL, SUPABASE_SERVICE_KEY   — შეკვეთების ბაზა (რიგი, სტატუსი, შავი სია)
const {
  parseBody, clientIp, rateLimiter, clean, escHtml, phoneKey,
  priceFromLabel, normalizePriceLabel, newOrderCode,
  dbConfigured, sb, sbJson, sendTelegram
} = require('./_lib');

const limiter = rateLimiter(8, 60 * 60 * 1000);
const VIP_PRICE = 100;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const hasTelegram = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
  if (!hasTelegram && !dbConfigured()) return res.status(500).json({ error: 'not configured' });

  if (limiter.hit(clientIp(req))) return res.status(429).json({ error: 'Too many requests' });

  const b = parseBody(req);
  if (!b) return res.status(400).json({ error: 'Bad JSON' });

  // ტელეფონი: მხოლოდ ციფრები, +, ინტერვალი, ტირე და ფრჩხილები
  const phone = clean(b.phone, 30);
  if (!/^[+\d\s\-()]{9,30}$/.test(phone) || phoneKey(phone).length < 9) {
    return res.status(400).json({ error: 'Bad phone' });
  }

  // შავი სია (სერვერზე, ყველა მოწყობილობისთვის)
  if (dbConfigured()) {
    try {
      const bl = await sbJson(`blacklist?select=phone&phone=eq.${phoneKey(phone)}&limit=1`, 3000);
      if (bl.length) return res.status(403).json({ error: 'blocked' });
    } catch (e) { /* ბაზის შეცდომისას შეკვეთას არ ვბლოკავთ */ }
  }

  // ფასი და VIP სერვერზე დგინდება, კლიენტის რიცხვს არ ვენდობით
  const isVip = b.isVip === true;
  const priceLabel = isVip ? `${VIP_PRICE}₾` : normalizePriceLabel(b.priceLabel);
  const price = isVip ? VIP_PRICE : priceFromLabel(priceLabel, 20);
  const code = newOrderCode(isVip ? 'VIP' : 'FX');

  const row = {
    order_code: code, is_vip: isVip, phone, device: clean(b.device, 120),
    case_title: clean(b.caseTitle, 200), price_label: priceLabel, anydesk: clean(b.anydesk, 60),
    note: clean(b.note, 400), tech_note: clean(b.techNote, 300), price, status: 'queued', paid: false
  };

  const f = (label, v) => v ? `${label} ${escHtml(v)}\n` : '';
  const text =
    `${isVip ? '👑 <b>VIP მოთხოვნა</b>' : '🔧 <b>ახალი შეკვეთა</b>'} <code>${code}</code>\n\n` +
    f('📱', row.device) + f('🛠', row.case_title) + f('💰', row.price_label) +
    `📞 <code>${escHtml(phone)}</code>\n` +
    f('🔢 AnyDesk:', row.anydesk) + f('💬', row.note) + f('📝', row.tech_note);

  let saved = false;
  if (dbConfigured()) {
    try {
      const r = await sb('orders', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) }, 5000);
      saved = r.ok;
    } catch (e) { saved = false; }
  }
  const notified = hasTelegram ? await sendTelegram(text) : false;

  if (!saved && !notified) return res.status(502).json({ error: 'Order could not be delivered' });
  return res.status(200).json({ ok: true, id: code, priceLabel, price, tracked: saved });
};
