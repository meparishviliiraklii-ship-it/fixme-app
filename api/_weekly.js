// ყოველკვირეული ბიზნეს-ანგარიში Telegram-ში.
// ციფრებს მხოლოდ კოდი ითვლის; Gemini წერს მხოლოდ 3 რჩევას. რჩევების ჩავარდნა ანგარიშს არ აჩერებს.
// იძახებს: api/digest.js (კვირაობით 23:00-ზე) და api/admin.js (action: weeklyReport).
const { sbJson, sendTelegram, escHtml } = require('./_lib');

const DAY = 86400e3;
const TBILISI_OFFSET_H = 4; // UTC+4, ზაფხულის დრო არ აქვს

const ts = r => Date.parse(r.created_at) || 0;
const inRange = (rows, from, to) => rows.filter(r => { const t = ts(r); return t >= from && t < to; });
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function topCounts(values, n) {
  const c = {};
  values.filter(Boolean).forEach(v => { c[v] = (c[v] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, n);
}

function weekNumbers(q, o, f) {
  return {
    queries: q.length,
    orders: o.length,
    paidRevenue: o.filter(x => x.paid).reduce((s, x) => s + (Number(x.price) || 0), 0),
    cancelled: o.filter(x => x.status === 'cancelled').length,
    conversionPct: pct(o.length, q.length),
    helpedPct: pct(f.filter(x => x.helped).length, f.length),
    feedback: f.length,
    aiFailed: q.filter(x => x.ai_ok === false).length
  };
}

// rows: { queries, orders, feedback } — ბოლო 14 დღის ჩანაწერები
function buildWeeklyStats(rows, nowMs) {
  const curFrom = nowMs - 7 * DAY, prevFrom = nowMs - 14 * DAY;
  const q = inRange(rows.queries || [], curFrom, nowMs), qp = inRange(rows.queries || [], prevFrom, curFrom);
  const o = inRange(rows.orders || [], curFrom, nowMs), op = inRange(rows.orders || [], prevFrom, curFrom);
  const f = inRange(rows.feedback || [], curFrom, nowMs), fp = inRange(rows.feedback || [], prevFrom, curFrom);

  const hours = topCounts(q.map(x => String((new Date(ts(x)).getUTCHours() + TBILISI_OFFSET_H) % 24)), 1);
  const h = hours.length ? parseInt(hours[0][0], 10) : null;
  const hh = n => String(n).padStart(2, '0') + ':00';

  return {
    from: curFrom, to: nowMs,
    cur: weekNumbers(q, o, f),
    prev: weekNumbers(qp, op, fp),
    topProblems: topCounts(q.map(x => x.title), 5),
    notHelped: topCounts(f.filter(x => !x.helped).map(x => x.title), 3),
    busiestHour: h === null ? null : `${hh(h)}–${hh((h + 1) % 24)}`,
    topBrands: topCounts(q.map(x => x.brand), 3)
  };
}

function change(cur, prev) {
  if (!prev) return cur ? ' (ახალი)' : '';
  const d = Math.round(((cur - prev) / prev) * 100);
  return ` (${d >= 0 ? '+' : ''}${d}%)`;
}

function dateLabel(ms) {
  const d = new Date(ms + TBILISI_OFFSET_H * 3600e3);
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatWeekly(st, tips) {
  const c = st.cur, p = st.prev, e = escHtml;
  const list = rows => rows.map(([t, n]) => `• ${e(String(t).slice(0, 70))} (${n})`).join('\n');
  let m = `📊 <b>Fix Me — კვირის ანგარიში</b> (${dateLabel(st.from)}–${dateLabel(st.to - 1)})\n\n`;
  m += `💬 კითხვები: <b>${c.queries}</b>${change(c.queries, p.queries)}\n`;
  m += `📥 შეკვეთები: <b>${c.orders}</b>${change(c.orders, p.orders)}\n`;
  m += `💰 გადახდილი: <b>${c.paidRevenue}₾</b>${change(c.paidRevenue, p.paidRevenue)}\n`;
  if (c.cancelled) m += `❌ გაუქმებული: <b>${c.cancelled}</b>\n`;
  m += `🔄 კითხვიდან შეკვეთამდე: <b>${c.conversionPct}%</b>\n`;
  if (c.feedback) m += `🙌 უფასო რჩევამ უშველა: <b>${c.helpedPct}%</b> (${c.feedback} პასუხიდან)\n`;
  if (c.aiFailed) m += `⚠️ AI-მ ვერ უპასუხა: <b>${c.aiFailed}</b>\n`;
  if (st.topProblems.length) m += `\n🔥 <b>ხშირი პრობლემები:</b>\n${list(st.topProblems)}\n`;
  if (st.notHelped.length) m += `\n👎 <b>სადაც რჩევამ ვერ უშველა:</b>\n${list(st.notHelped)}\n`;
  if (st.busiestHour) m += `\n⏰ ყველაზე აქტიური დრო: <b>${st.busiestHour}</b>\n`;
  if (st.topBrands.length) m += `📱 ხშირი ბრენდები: ${st.topBrands.map(([b, n]) => `${e(b)} (${n})`).join(', ')}\n`;
  if (tips && tips.length) m += `\n💡 <b>რჩევები შემდეგი კვირისთვის:</b>\n${tips.map((t, i) => `${i + 1}. ${e(t)}`).join('\n')}\n`;
  return m;
}

// 3 მოკლე რჩევა Gemini-სგან; ნებისმიერი შეცდომისას — []
async function weeklyTips(st) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !st.cur.queries) return [];
  const model = process.env.AI_MODEL || 'gemini-flash-lite-latest';
  const prompt = `შენ ხარ მცირე ბიზნესის ანალიტიკოსი. Fix Me სმარტფონების დისტანციური დახმარების სერვისია საქართველოში:
უფასო AI რჩევა, ხოლო საჭიროებისას ფასიანი სპეციალისტი AnyDesk-ით (20₾-დან).
ქვემოთ კვირის ციფრებია (JSON). დაწერე ზუსტად 3 მოკლე, კონკრეტული რჩევა ქართულად (თითო ≤ 25 სიტყვა),
რა გააკეთოს მფლობელმა შემდეგ კვირას (მაგ. რომელ პრობლემაზე დაამატოს ცოდნის ბაზის ქეისი, როდის იყოს ხელმისაწვდომი).
ციფრები არ გამოიგონო — მხოლოდ მოცემულს დაეყრდენი. დაიცავი ქართული ორთოგრაფია.
${JSON.stringify({ cur: st.cur, prev: st.prev, topProblems: st.topProblems, notHelped: st.notHelped, busiestHour: st.busiestHour, topBrands: st.topBrands })}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, responseMimeType: 'application/json', responseSchema: { type: 'ARRAY', items: { type: 'STRING' } } }
      }),
      signal: ctl.signal
    });
    if (!r.ok) return [];
    const data = await r.json();
    const raw = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts[0].text;
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr.slice(0, 3).map(x => String(x).slice(0, 300)).filter(Boolean) : [];
  } catch (e) {
    return [];
  } finally {
    clearTimeout(t);
  }
}

async function sendWeeklyReport(nowMs = Date.now()) {
  const since = encodeURIComponent(new Date(nowMs - 14 * DAY).toISOString());
  const [queries, orders, feedback] = await Promise.all([
    sbJson(`queries?select=created_at,title,ai_ok,brand&created_at=gte.${since}&limit=5000`),
    sbJson(`orders?select=created_at,price,paid,status&created_at=gte.${since}&limit=2000`),
    sbJson(`advice_feedback?select=created_at,helped,title&created_at=gte.${since}&limit=5000`).catch(() => [])
  ]);
  const st = buildWeeklyStats({ queries, orders, feedback }, nowMs);
  const tips = await weeklyTips(st);
  return sendTelegram(formatWeekly(st, tips));
}

module.exports = { buildWeeklyStats, formatWeekly, weeklyTips, sendWeeklyReport };
