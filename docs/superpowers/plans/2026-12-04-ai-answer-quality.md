# AI Answer Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AI answers start with the likely cause, give 3-5 real, explained steps, and are grounded in the matching knowledge-base case when there is one.

**Architecture:** The browser already finds the best knowledge-base case (`matchLocalKnowledgeBase`). It now sends that case as `kbHint` with the diagnose request; `api/diagnose.js` sanitizes it and adds it to the Gemini prompt next to stricter answer rules. A new "slow charging" case joins the default knowledge base.

**Tech Stack:** Vanilla JS (index.html), Node serverless (api/diagnose.js), Playwright + mocked fetch for tests.

**Spec:** `docs/superpowers/specs/2026-12-04-ai-answer-quality-design.md`

## Global Constraints
- `kbHint` limits: title 200, explanation 800, steps ≤ 8 × 300 chars, warning 300, priceLabel 20.
- `kbHint` is sent only when the match is a real case (`id !== 'fallback-custom'`); otherwise the field is omitted / `null`.
- Prompt text and the new case are in correct Georgian orthography.
- Price still passes through `normalizePriceLabel`.

## Review Focus
- A malformed `kbHint` (string, array, huge text, missing fields) must not crash diagnose and must not exceed the limits in the prompt.
- A query that matches no case must send no `kbHint` (no wrong case forced on the AI).
- When Gemini fails, the local fallback answer must still use the same matched case as before.
- The new intent group must not steal queries from existing groups (font / vibration / ads self-test results unchanged).
- A brand-generic context ("Android") still produces the "Settings search" rule in the prompt.

---

### Task 1: Server — stricter rules and `kbHint` in the prompt

**Files:**
- Modify: `api/diagnose.js` (system prompt rules ~line 61-72; prompt `parts` ~line 74)
- Test: `/tmp/claude-0/s/339614080186/scratchpad/ai-quality-test.js` (extend; scratchpad, not committed)

**Interfaces:**
- Produces: request body field `kbHint: { title: string, explanation: string, steps: string[], warning: string, priceLabel: string } | null`; helper `cleanKbHint(raw: unknown) -> object | null` inside diagnose.js.

- [ ] **Step 1: Extend the test** — new cases in ai-quality-test.js:
  - prompt (systemInstruction text) contains `ყველაზე სავარაუდო მიზეზ`, `3-5`, `ძიება` (Settings search rule), `არ გამოიგონო`.
  - request with `kbHint: { title:'T', explanation:'E', steps:['s1','s2'], warning:'W', priceLabel:'20₾' }` → user `parts[0].text` contains `სპეციალისტის ცოდნის ბაზა`, `T`, `s1`.
  - request with `kbHint: 'x'` and with `kbHint: { steps: Array(50).fill('y'.repeat(1000)) }` → status 200, prompt contains no step longer than 300 chars and at most 8 steps.
  - request without `kbHint` → `parts[0].text` does not contain `ცოდნის ბაზა`.
- [ ] **Step 2: Run** `node …/ai-quality-test.js` → Expected: FAIL on the new checks.
- [ ] **Step 3: Implement** the four prompt rules (spec "დიზაინი") and `cleanKbHint`; append the hint block to `parts[0].text` only when `cleanKbHint` returns an object.
- [ ] **Step 4: Run** the test → Expected: PASS; run `…/api-test.js` → `diag` 200.
- [ ] **Step 5: Commit** `api/diagnose.js` — "AI: stricter answer rules and knowledge-base grounding (server)".

### Task 2: Client — send `kbHint`; add the slow-charging case

**Files:**
- Modify: `index.html` — `callGeminiDiagnosis(queryText, ctx, photoObj, kbHint)` (~1858), `runDiagnosis` (~1921, ~1939), `DEFAULT_KNOWLEDGE_BASE` (new case), `INTENT_GROUPS` (new group), `runRegressionSelfTest` (new check).
- Test: `/tmp/claude-0/s/339614080186/scratchpad/kbhint-test.js` (new, Playwright, mocked `/api/*`, server on 127.0.0.1:8765)

**Interfaces:**
- Consumes: `kbHint` shape from Task 1.
- Produces: `buildKbHint(item, ctx) -> kbHint | null` (null when `item.id === 'fallback-custom'`), case id `kb-slow-charging-1`.

- [ ] **Step 1: Write the test** — intercept the `/api/diagnose` POST body:
  - query `ნელა იტენება ტელეფონი როცა იუთუბს ვუყურებ` (ctx Samsung) → `kbHint.title` is the new case's Samsung title, `steps.length` between 3 and 8.
  - query `რაღაც უცნაური პრობლემა xyz` → `kbHint` is `null`/absent.
  - `matchLocalKnowledgeBase('ფონტის გადიდება', samsungCtx).id === 'kb-font-display-size-1'` and the SMS-vibration query still → `kb-sound-vibration-1` (no theft).
  - mock diagnose 502 → local fallback title equals the new case title (fallback still uses the match).
  - no `pageerror`.
- [ ] **Step 2: Run** → Expected: FAIL (`kbHint` absent).
- [ ] **Step 3: Implement** `buildKbHint`; compute the match once in `runDiagnosis` and reuse it for both the hint and the fallback. Add case `kb-slow-charging-1` (os `all`, brand `ყველა`, price 20, `priceLabel: '20₾'`, tier `remote_mobile`): causes = heat throttling, fast charging off, weak cable/charger, dirty port, bright screen and background apps; `title_/steps_` variants for `samsung` (Settings > Battery > More battery settings > Fast charging), `iphone` (Settings > Battery > Battery Health & Charging; Optimized Charging explanation), `xiaomi` (Settings > Battery). Intent group: phrases `ნელა იტენება`, `ნელა იმუხტება`, `დატენვა ნელია`; tokens `იტენება`, `დატენვ`, `დამტენ`, `charging`. Add the slow-charging query to `runRegressionSelfTest`.
- [ ] **Step 4: Run** the test → PASS; rerun scratchpad `e2e.js` and `fb.js` → `pwned: 0`, `errs: []`.
- [ ] **Step 5: Commit** `index.html` (+ `css/tailwind.css` only if rebuilt) — "AI: send matching knowledge-base case; add slow-charging case".
