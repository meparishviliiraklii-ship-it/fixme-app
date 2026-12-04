# Specialist CTA: help first, paid service second — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the early paid-specialist prompts with one quiet, honest link under the main button, so free help leads.

**Architecture:** Single static page (`index.html`, vanilla JS, prebuilt Tailwind CSS). Remove two elements and their JS references; add one link that reuses `openRemoteModal(true)`. No server changes.

**Tech Stack:** HTML, vanilla JS, Tailwind v3 (prebuilt `css/tailwind.css`), Playwright for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-04-specialist-cta-design.md`

## Global Constraints
- Link copy, exactly: `📞 დაუკავშირდი სპეციალისტს` (the clickable part) followed by ` — ფასიანი მომსახურება` (plain text).
- No „წერა გიჭირთ?" anywhere.
- Prices unchanged; the order modal and „რას ვაგვარებთ" still show them.
- After editing, rebuild CSS: `npx tailwindcss@3 -c tools/tailwind.config.js -i tools/tailwind.in.css -o css/tailwind.css --minify`.

## Review Focus
- Diagnosis result renders with no JS error after the two elements are gone (their old `getElementById` calls would throw on `null`).
- Link opens the order modal in generic mode (default 20₾, no diagnosis title) when no diagnosis has run.
- „😕 ვერ მოვაგვარე" still highlights `#res-remote-main-btn` with `ring-4`.
- Bottom button still shows the diagnosis price (e.g. `(50₾-70₾)` for a USB case).
- Existing flows unchanged: order submit, tracker, admin, feedback (rerun the scratchpad e2e/fb tests).

---

### Task 1: Quiet specialist link; remove early paid prompts

**Files:**
- Modify: `index.html` — after `#btn-diagnose` (~line 388): add link; delete `<section id="quick-service-banner">` (~508); delete `#res-remote-top-btn` button (~425); in `renderDiagnosisResult` delete the lines that touch `quick-service-banner` (~2036) and `res-remote-top-btn` (~2060).
- Modify: `css/tailwind.css` — rebuilt.
- Test: Playwright script in the scratchpad (not committed), mocked `/api/*`.

**Interfaces:**
- Consumes: `openRemoteModal(isGeneric: boolean)` (existing), `sendAdviceFeedback(helped: boolean)` (existing).
- Produces: link element `#specialist-link` (button) with `onclick="openRemoteModal(true)"`.

- [ ] **Step 1: Write the browser check** — load page, assert:
  - `#specialist-link` visible, its paragraph text contains `დაუკავშირდი სპეციალისტს` and `ფასიანი მომსახურება`; page text has no `გიჭირთ`.
  - `#quick-service-banner` and `#res-remote-top-btn` count is 0.
  - clicking `#specialist-link` → `#remote-modal` visible, `#remote-modal-price-badge` = `20₾`.
  - run a diagnosis (mock `priceLabel: '50₾-70₾'`) → result visible, no `pageerror`, `#res-remote-main-btn` text contains `50₾-70₾`.
  - click „😕 ვერ მოვაგვარე" → `#res-remote-main-btn` has class `ring-4`.
- [ ] **Step 2: Run it; expect FAIL** (`#specialist-link` missing).
- [ ] **Step 3: Make the edits listed under Files.** Link markup: a centered `<p class="text-center text-xs text-slate-500 mt-2.5">` wrapping `<button id="specialist-link" type="button" class="font-bold text-blue-700 underline underline-offset-4">📞 დაუკავშირდი სპეციალისტს</button> — ფასიანი მომსახურება`. Rebuild CSS.
- [ ] **Step 4: Run the check; expect PASS.** Then rerun the existing e2e and feedback scripts; expect `pwned: 0`, `errs: []`.
- [ ] **Step 5: Screenshot main screen and result at iPhone size for the user; commit and push.**

```bash
git add index.html css/tailwind.css docs/superpowers/plans/2026-12-04-specialist-cta.md
git commit -m "Show paid specialist option after free help, with neutral wording"
```
