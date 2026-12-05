// საჯარო მონაცემები ყველა მომხმარებლისთვის (Supabase-დან):
//   GET  /api/public              → სპეციალისტის სტატუსი, რიგი, რეკვიზიტები, ცოდნის ბაზა, შეფასებები
//   GET  /api/public?order=FX-... → კონკრეტული შეკვეთის სტატუსი და ადგილი რიგში
//   POST /api/public {action:'review', ...}   → ახალი შეფასება (გამოჩნდება დადასტურების შემდეგ)
//   POST /api/public {action:'feedback', ...} → დაეხმარა თუ არა უფასო რჩევა
const {
  parseBody, clientIp, rateLimiter, clean, ORDER_CODE_RE,
  dbConfigured, sb, sbJson, getSetting
} = require('./_lib');

const reviewLimiter = rateLimiter(3, 60 * 60 * 1000);
const trackLimiter = rateLimiter(240, 60 * 60 * 1000);
const feedbackLimiter = rateLimiter(20, 60 * 60 * 1000);

const countRows = path => sb(path, { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0' } }, 5000)
  .then(r => parseInt((r.headers.get('content-range') || '').split('/')[1], 10) || 0).catch(() => 0);

async function orderStatus(code) {
  const rows = await sbJson(`orders?select=order_code,status,created_at,price_label,device,paid&order_code=eq.${encodeURIComponent(code)}&limit=1`, 5000);
  if (!rows.length) return null;
  const o = rows[0];
  const status = (!o.status || o.status === 'new') ? 'queued' : o.status;
  let position = 0;
  if (status === 'queued' || status === 'in_progress') {
    // რამდენი აქტიური შეკვეთაა ამაზე ადრე შემოსული (+1 = ჩემი ადგილი)
    const ahead = await sbJson(`orders?select=order_code&status=in.(new,queued,in_progress)&created_at=lt.${encodeURIComponent(o.created_at)}&limit=500`, 5000);
    position = ahead.length + 1;
  }
  return { id: o.order_code, status, position, priceLabel: o.price_label || '', device: o.device || '', paid: !!o.paid };
}

module.exports = async (req, res) => {
  if (!dbConfigured()) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ configured: false });
  }

  try {
    if (req.method === 'GET') {
      const q = req.query || {};
      if (q.order) {
        res.setHeader('Cache-Control', 'no-store');
        if (trackLimiter.hit(clientIp(req))) return res.status(429).json({ error: 'Too many requests' });
        const code = String(q.order).toUpperCase().slice(0, 20);
        if (!ORDER_CODE_RE.test(code)) return res.status(400).json({ error: 'bad id' });
        const st = await orderStatus(code);
        if (!st) return res.status(404).json({ error: 'not found' });
        return res.status(200).json(st);
      }

      const [status, bank, kb, reviews, active, completed, helped] = await Promise.all([
        getSetting('status').catch(() => null),
        getSetting('bank').catch(() => null),
        getSetting('kb').catch(() => null),
        sbJson('reviews?select=id,author,device,stars,text,created_at&approved=eq.true&order=created_at.desc&limit=50', 5000).catch(() => []),
        sbJson('orders?select=order_code&status=in.(new,queued,in_progress,awaiting_payment)&limit=500', 5000).catch(() => []),
        countRows('orders?select=order_code&status=eq.completed'),
        countRows('advice_feedback?select=id&helped=eq.true')
      ]);
      // მცირე ქეში CDN-ზე, რომ ბაზა არ გადაიტვირთოს
      res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
      return res.status(200).json({
        configured: true,
        status: status || { isBreak: false, returnTime: '10:00' },
        activeCount: active.length,
        completedCount: completed,
        helpedCount: helped,
        bank: bank || null,
        kb: Array.isArray(kb) && kb.length ? kb : null,
        reviews
      });
    }

    if (req.method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      const b = parseBody(req);
      if (b && b.action === 'feedback') {
        if (typeof b.helped !== 'boolean') return res.status(400).json({ error: 'bad request' });
        if (feedbackLimiter.hit(clientIp(req))) return res.status(429).json({ error: 'Too many requests' });
        const r = await sb('advice_feedback', {
          method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            helped: b.helped, title: clean(b.title, 200), query_text: clean(b.query, 600),
            brand: clean(b.brand, 40), model: clean(b.model, 80), source: b.source === 'kb' ? 'kb' : 'ai'
          })
        }, 5000);
        if (!r.ok) return res.status(502).json({ error: 'db ' + r.status });
        return res.status(200).json({ ok: true });
      }
      if (!b || b.action !== 'review') return res.status(400).json({ error: 'bad request' });
      if (reviewLimiter.hit(clientIp(req))) return res.status(429).json({ error: 'Too many requests' });

      const text = clean(b.text, 500);
      const stars = Math.max(1, Math.min(5, parseInt(b.stars, 10) || 5));
      if (!text && !b.orderCode) return res.status(400).json({ error: 'empty' });

      // დასრულებული შეკვეთის კლიენტის შეფასება ავტომატურად ქვეყნდება,
      // დანარჩენი — ადმინის დადასტურების შემდეგ
      let approved = false, orderCode = null;
      if (b.orderCode) {
        const code = String(b.orderCode).toUpperCase().slice(0, 20);
        if (ORDER_CODE_RE.test(code)) {
          const o = await sbJson(`orders?select=status&order_code=eq.${code}&limit=1`, 4000).catch(() => []);
          const already = await sbJson(`reviews?select=id&order_code=eq.${code}&limit=1`, 4000).catch(() => []);
          if (already.length) return res.status(409).json({ error: 'already reviewed' });
          if (o.length && o[0].status === 'completed') { approved = true; orderCode = code; }
        }
      }

      const r = await sb('reviews', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          author: clean(b.author, 40) || (approved ? 'დადასტურებული კლიენტი' : 'მომხმარებელი'),
          device: clean(b.device, 60) || 'სმარტფონი',
          stars, text: text || 'სწრაფი და ხარისხიანი დისტანციური დახმარება.',
          order_code: orderCode, approved
        })
      }, 5000);
      if (!r.ok) return res.status(502).json({ error: 'db ' + r.status });
      return res.status(200).json({ ok: true, approved });
    }

    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'request failed' });
  }
};
