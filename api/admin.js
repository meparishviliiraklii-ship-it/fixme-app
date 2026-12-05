// სპეციალისტის პანელის სერვერული ნაწილი. გარემოს ცვლადები (Vercel):
//   ADMIN_PASSWORD                     — შენი პაროლი (გრძელი, უნიკალური)
//   SUPABASE_URL, SUPABASE_SERVICE_KEY — ბაზა
const {
  parseBody, clientIp, rateLimiter, sameSecret, clean, phoneKey, ORDER_CODE_RE,
  sb, sbJson, setSetting
} = require('./_lib');

const { sendWeeklyReport } = require('./_weekly');

const fails = rateLimiter(8, 15 * 60 * 1000);
// awaiting_payment = ფასი დადასტურდა, ველით გადახდას; cancelled = გაუქმდა (არ ითვლება არც რიგში, არც მოგვარებულად)
const STATUSES = ['new', 'queued', 'in_progress', 'awaiting_payment', 'completed', 'cancelled'];
const MAX_KB_BYTES = 300 * 1024;

const ok = (res, extra) => res.status(200).json(Object.assign({ ok: true }, extra || {}));
async function must(r) {
  if (!r.ok) throw new Error('db ' + r.status);
  return r;
}

// ცოდნის ბაზის ერთი ქეისის გასუფთავება (მხოლოდ ცნობილი ველები)
function cleanKbItem(it) {
  if (!it || typeof it !== 'object') return null;
  const str = (v, n) => clean(v, n);
  const arr = (v, n, m) => Array.isArray(v) ? v.slice(0, n).map(x => clean(x, m)).filter(Boolean) : undefined;
  const out = {
    id: str(it.id, 60) || ('kb-' + Date.now()),
    os: ['all', 'android', 'ios'].includes(it.os) ? it.os : 'all',
    brand: str(it.brand, 40) || 'ყველა',
    tier: it.tier === 'usb_pc' ? 'usb_pc' : 'remote_mobile',
    price: Math.max(0, Math.min(1000, parseInt(it.price, 10) || 20)),
    priceLabel: str(it.priceLabel, 20) || '20₾',
    usageCount: Math.max(0, parseInt(it.usageCount, 10) || 0),
    isTransferTool: !!it.isTransferTool,
    keywords: arr(it.keywords, 40, 80) || [],
    title: str(it.title, 200),
    explanation: str(it.explanation, 1500),
    steps: arr(it.steps, 20, 600) || [],
    warning: str(it.warning, 500),
    techNote: str(it.techNote, 500)
  };
  // ბრენდის მიხედვით ვარიანტები (title_samsung, steps_iphone ...)
  ['samsung', 'xiaomi', 'honor', 'iphone'].forEach(k => {
    if (it['title_' + k]) out['title_' + k] = str(it['title_' + k], 200);
    if (it['explanation_' + k]) out['explanation_' + k] = str(it['explanation_' + k], 1500);
    const s = arr(it['steps_' + k], 20, 600);
    if (s && s.length) out['steps_' + k] = s;
  });
  return out.title ? out : null;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const pass = process.env.ADMIN_PASSWORD;
  const missing = ['ADMIN_PASSWORD', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'].filter(k => !process.env[k]);
  if (missing.length) {
    // მხოლოდ ცვლადების სახელები (მნიშვნელობები არა), რომ პრობლემა მარტივად გამოჩნდეს
    return res.status(500).json({ error: 'not configured', missing });
  }
  const ip = clientIp(req);
  if (fails.blocked(ip)) return res.status(429).json({ error: 'too many attempts' });

  const b = parseBody(req);
  if (!b) return res.status(400).json({ error: 'Bad JSON' });
  if (!sameSecret(b.password || '', pass)) {
    fails.hit(ip);
    return res.status(401).json({ error: 'wrong password' });
  }

  try {
    switch (b.action) {
      case 'list': {
        // შეკვეთების ცხრილი აუცილებელია: მისი შეცდომა ცალკე ვაჩვენოთ
        const ordersRes = await sb('orders?select=*&order=created_at.desc&limit=300', { method: 'GET' });
        if (!ordersRes.ok) {
          let detail = '';
          try { const j = await ordersRes.json(); detail = String(j.message || j.hint || j.code || '').slice(0, 200); } catch (e) {}
          return res.status(502).json({ error: 'db', dbStatus: ordersRes.status, detail });
        }
        const [orders, queries, reviews, blacklist, feedback] = await Promise.all([
          ordersRes.json(),
          sbJson('queries?select=created_at,query_text,brand,model,lang,title,price_label,ai_ok,error&order=created_at.desc&limit=40').catch(() => []),
          sbJson('reviews?select=*&order=created_at.desc&limit=200').catch(() => []),
          sbJson('blacklist?select=phone&limit=1000').catch(() => []),
          sbJson('advice_feedback?select=created_at,helped,title,query_text,brand,model,source&order=created_at.desc&limit=100').catch(() => [])
        ]);
        return ok(res, { orders, queries, reviews, blacklist: blacklist.map(x => x.phone), feedback });
      }

      case 'update': {
        const code = String(b.id || '').slice(0, 20);
        if (!ORDER_CODE_RE.test(code) && !/^[A-Za-z0-9-]{1,20}$/.test(code)) return res.status(400).json({ error: 'bad id' });
        const patch = {};
        if (b.status !== undefined) {
          if (!STATUSES.includes(b.status)) return res.status(400).json({ error: 'bad status' });
          patch.status = b.status;
        }
        if (b.paid !== undefined) patch.paid = !!b.paid;
        if (b.price !== undefined) {
          // ფასს ადმინი ადასტურებს დიაგნოზის შემდეგ; გადახდის შემდეგ აღარ იცვლება
          if (!Number.isInteger(b.price) || b.price < 1 || b.price > 1000) return res.status(400).json({ error: 'bad price' });
          const cur = await sbJson(`orders?select=paid&order_code=eq.${encodeURIComponent(code)}&limit=1`);
          if (cur.length && cur[0].paid) return res.status(409).json({ error: 'already paid' });
          patch.price = b.price;
          patch.price_label = `${b.price}₾`;
        }
        if (!Object.keys(patch).length) return res.status(400).json({ error: 'nothing to update' });
        await must(await sb(`orders?order_code=eq.${encodeURIComponent(code)}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch)
        }));
        return ok(res);
      }

      case 'weeklyReport': {
        const sent = await sendWeeklyReport();
        return sent ? ok(res) : res.status(502).json({ error: 'telegram failed' });
      }

      case 'setStatus': {
        const returnTime = /^\d{1,2}:\d{2}$/.test(String(b.returnTime || '')) ? b.returnTime : '10:00';
        await setSetting('status', { isBreak: !!b.isBreak, returnTime });
        return ok(res);
      }

      case 'setBank': {
        const bank = {
          holder: clean(b.holder, 80),
          whatsapp: clean(b.whatsapp, 20).replace(/\D/g, ''),
          tbc: clean(b.tbc, 34).replace(/\s/g, '').toUpperCase(),
          bog: clean(b.bog, 34).replace(/\s/g, '').toUpperCase()
        };
        if ((bank.tbc && !/^GE\d{2}[A-Z0-9]{18}$/.test(bank.tbc)) || (bank.bog && !/^GE\d{2}[A-Z0-9]{18}$/.test(bank.bog))) {
          return res.status(400).json({ error: 'bad iban' });
        }
        await setSetting('bank', bank);
        return ok(res, { bank });
      }

      case 'setKb': {
        if (b.kb === null) { // საწყისზე დაბრუნება
          await must(await sb('settings?key=eq.kb', { method: 'DELETE', headers: { Prefer: 'return=minimal' } }));
          return ok(res);
        }
        if (!Array.isArray(b.kb) || b.kb.length > 300) return res.status(400).json({ error: 'bad kb' });
        const kb = b.kb.map(cleanKbItem).filter(Boolean);
        if (Buffer.byteLength(JSON.stringify(kb)) > MAX_KB_BYTES) return res.status(400).json({ error: 'kb too large' });
        await setSetting('kb', kb);
        return ok(res);
      }

      case 'blacklistAdd': {
        const phone = phoneKey(b.phone);
        if (phone.length < 9) return res.status(400).json({ error: 'bad phone' });
        await must(await sb('blacklist?on_conflict=phone', {
          method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ phone })
        }));
        return ok(res);
      }

      case 'blacklistRemove': {
        const phone = phoneKey(b.phone);
        await must(await sb(`blacklist?phone=eq.${phone}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }));
        return ok(res);
      }

      case 'reviewApprove':
      case 'reviewDelete': {
        const id = parseInt(b.id, 10);
        if (!Number.isFinite(id)) return res.status(400).json({ error: 'bad id' });
        const opts = b.action === 'reviewDelete'
          ? { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
          : { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ approved: true }) };
        await must(await sb(`reviews?id=eq.${id}`, opts));
        return ok(res);
      }

      default:
        return res.status(400).json({ error: 'bad action' });
    }
  } catch (e) {
    const timeout = e && e.name === 'AbortError';
    return res.status(502).json({ error: timeout ? 'db timeout' : 'request failed', detail: String((e && e.message) || e).slice(0, 200) });
  }
};
