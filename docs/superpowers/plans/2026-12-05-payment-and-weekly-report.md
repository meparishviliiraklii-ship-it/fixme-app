# Payment After Diagnosis + Weekly Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One clear payment rule (pay after diagnosis, before the fix) with admin price confirmation and cancel; plus a Monday business report in Telegram.

**Architecture:** New order statuses `awaiting_payment` and `cancelled` flow through admin API, public tracker API and digest; the client page shows IBANs only when payment is requested. The weekly report is a pure stats builder plus a Gemini tips call, sent by the existing daily cron on Mondays and by an admin button.

**Tech Stack:** Vanilla JS (index.html), Node serverless (api/*.js), Supabase REST, Telegram Bot API, Gemini; tests are Node scripts with mocked fetch and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-payment-after-diagnosis-design.md`, `docs/superpowers/specs/2026-12-05-weekly-report-design.md`

## Global Constraints
- Statuses: `new, queued, in_progress, awaiting_payment, completed, cancelled`. Active = `new, queued, in_progress, awaiting_payment`. Queue position counts only `new, queued, in_progress`.
- Price accepted by admin API: integer 1–1000, only while the order is not `paid`; sets `price` and `price_label = '<N>₾'`.
- Phrases „გადახდა შედეგის ნახვისას" and „შედეგის ნახვის შემდეგ" must not remain anywhere.
- Weekly report numbers come only from code; Gemini writes tips only; tips failure never blocks the report.
- All Georgian text in correct orthography.

## Review Focus
- An `awaiting_payment` order must not push other clients' queue numbers back.
- A cancelled order must not count as solved (`completedCount`) nor auto-approve a review.
- Price change after payment must be refused by the server (client cannot bypass by POSTing).
- Weekly report on a week with zero data must still send (no division by zero, no NaN%).
- Monday detection must use the cron run's date (05:00 UTC Monday) and not send twice a day.

---

### Task 1: Server — new statuses, price, cancel, tracker data, digest

**Files:** Modify `api/admin.js`, `api/public.js`, `api/digest.js`. Test: scratchpad `payment-server-test.js` (mocked fetch).

**Interfaces — Produces:**
- admin `update` body: `{ id, status?, paid?, price? }`; `price` → 400 unless 1–1000 integer; → 409 if the order is already `paid`.
- `GET /api/public?order=` → `{ id, status, position, priceLabel, device, paid }`; `position` 0 unless status ∈ {queued, in_progress}.
- `activeCount` counts the four active statuses.
- `buildMessage(...)` gets a `cancelled24` count line.

- [ ] Step 1: tests — `awaiting_payment` and `cancelled` accepted; `price: 50` → PATCH body has `price:50, price_label:'50₾'`; `price: 0`/`'x'`/`2000` → 400; price on a paid order → 409; tracker response has `paid`; position query excludes `awaiting_payment` (inspect REST URL); active query includes it; digest message contains „გაუქმებული".
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run → PASS; rerun `api-test.js`.
- [ ] Step 5: commit "Payment flow: awaiting_payment/cancelled statuses and admin price (server)".

### Task 2: Client — texts, tracker states, admin buttons

**Files:** Modify `index.html` (order modal, `renderIbanCards` fallback text, FAQ + JSON-LD answer „როდის ვიხდი?", `renderClientTracker`, `renderAdminOrders`, `updateOrderStatus`, `toggleOrderPaid`, new `requestPayment(orderId)`, `cancelOrder(orderId)`), rebuild `css/tailwind.css`. Test: scratchpad `payment-client-test.js` (Playwright, mocked API).

**Interfaces — Consumes:** Task 1 shapes.

- [ ] Step 1: tests —
  - order modal: no IBAN cards; shows three steps text containing „დიაგნოზ" and „დაგიბრუნდებათ"; page has no „შედეგის ნახვისას"/„შედეგის ნახვის შემდეგ".
  - tracker `awaiting_payment, paid:false, priceLabel:'50₾'` → badge „💳 გადახდის მოლოდინი", text contains „50₾", IBAN cards visible; `in_progress, paid:true` → „გადახდა მიღებულია"; `cancelled` → „გაუქმდა".
  - tracker price element shows server `priceLabel` (50₾), not the stored 20₾.
  - admin: non-VIP active order has a price input and „💳 ფასი დადასტურდა" button; VIP has none; clicking with 50 → admin API called with `{status:'awaiting_payment', price:50}`, WhatsApp URL contains „50₾" and the TBC IBAN; „❌ გაუქმება" (confirm accepted) → `{status:'cancelled'}`; „💳 გადახდილია" on awaiting_payment → `{paid:true, status:'in_progress'}`.
  - admin queue numbers ignore awaiting_payment/cancelled; „active" filter hides cancelled.
- [ ] Step 2: run → FAIL. Step 3: implement. Step 4: run → PASS; rerun e2e/fb/kbhint/minors/call-case tests.
- [ ] Step 5: commit "Payment flow: pay after diagnosis — client texts, tracker, admin".

### Task 3: Weekly business report

**Files:** Create `api/_weekly.js`; modify `api/digest.js` (Monday send), `api/admin.js` (`weeklyReport` action), `index.html` (admin button „📊 კვირის ანგარიში ახლავე" in the orders tab), `vercel.json` (digest maxDuration 30). Test: scratchpad `weekly-test.js`.

**Interfaces — Produces:** `buildWeeklyStats({queries, orders, feedback}, nowMs) -> stats`, `formatWeekly(stats, tips: string[]) -> string (Telegram HTML)`, `weeklyTips(stats) -> Promise<string[]>`, `sendWeeklyReport() -> Promise<boolean>`.

- [ ] Step 1: tests — fixed fixture → counts this/prev week, `+50%`-style change, conversion %, helped %, top problems, not-helped titles, busiest Tbilisi hour, top brands; empty data → message sends with „0" and no „NaN"/„Infinity"; tips failure (Gemini 503) → message without the tips block; tips text HTML-escaped; digest on Monday 05:00 UTC calls Telegram twice, on Tuesday once; admin `weeklyReport` → 200 and one Telegram call.
- [ ] Step 2: run → FAIL. Step 3: implement. Step 4: run → PASS; rerun `api-test.js`.
- [ ] Step 5: commit "Weekly business report in Telegram (Mondays + admin button)".
