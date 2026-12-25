# Buyer Directory Decision Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the `Pembeli` tab into a decision panel: score each buyer's suitability, show a detail panel with breakdown and offers, and wire actions to the approval queue and route map.

**Architecture:** A pure scoring helper module (`src/lib/buyerScore.js`, unit-tested with `node --test`) drives the ranking and breakdown. `BuyersView` in `src/components/DataViews.jsx` gains filter/search/sort state, a selectable card list, and a sticky detail panel (same 2-col pattern as `ApprovalQueue`). `src/App.jsx` passes `offers` and two callbacks (`onOpenOffer`, `onOpenMap`). No backend changes.

**Tech Stack:** React 19, Vite, Tailwind v4, lucide-react, `node --test` for the pure helper.

**Spec:** `docs/superpowers/specs/2026-12-25-tanilink-buyer-directory-design.md`

## Global Constraints

- Indonesian UI copy; existing palette classes only (`#164E30`, `#14532D`, `#881337`, `#FAF9F6`, stone borders).
- No backend/DB changes. Data comes from `/api/buyers` (already has coords, reliability, avgPriceVsMarket, logisticsCost, maxOrderKg, channel, commodities) and `/api/offers` (has `buyerId`, `status`, `volumeKg`, `commodity`).
- Mobile (<1024px) layout must stack and not introduce horizontal overflow; keep `tap-target` on new buttons.
- Only touch `src/lib/buyerScore.js`, `src/lib/buyerScore.test.js`, `src/components/DataViews.jsx`, `src/App.jsx`.
- No git push. Commit per task.

## Review Focus

- `avgPriceVsMarket` is a string like `"+2.1%"` or `"-4.2%"` (also `"0.0%"`) — parsing must tolerate no sign and a missing `%`.
- Score clamping: extreme `avgPriceVsMarket` (e.g. `+50%`) or huge `logisticsCost` (e.g. `2_000_000`) must stay within 0–100, never NaN.
- A buyer whose only offer is `rejected`/`cancelled` must count as "Belum ada penawaran", not "penawaran berjalan".
- Selecting a buyer then filtering it out must not blank the detail panel.
- `logisticsCost` of 0 (or missing) still renders `Rp 0` and cost component 100.

---

### Task 1: Buyer scoring helper

**Files:**
- Create: `src/lib/buyerScore.js`
- Create: `src/lib/buyerScore.test.js`

**Interfaces:**
- Produces: `parseVsMarket(text) → number` (e.g. `"+2.1%"` → `2.1`, `"0.0%"` → `0`, garbage → `0`); `clamp(n) → number`; `computeBuyerScore(buyer) → { total: number, reliability: number, price: number, cost: number }` where each component is 0–100 and `total` is 0–100 rounded to 1 decimal; `scoreTier(total) → 'recommended' | 'ok' | 'review'` (≥85, 70–84, <70); `scoreLabel(tier) → 'Direkomendasikan' | 'Layak' | 'Perlu ditinjau'`.

- [ ] **Step 1: Write the failing test**

```js
// src/lib/buyerScore.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseVsMarket, computeBuyerScore, scoreTier, scoreLabel } from './buyerScore.js'

const base = { reliability: 98, avgPriceVsMarket: '+2.1%', logisticsCost: 450000 }

test('parseVsMarket reads signed percent strings and tolerates garbage', () => {
  assert.equal(parseVsMarket('+2.1%'), 2.1)
  assert.equal(parseVsMarket('-4.2%'), -4.2)
  assert.equal(parseVsMarket('0.0%'), 0)
  assert.equal(parseVsMarket('5'), 5)
  assert.equal(parseVsMarket(undefined), 0)
  assert.equal(parseVsMarket('n/a'), 0)
})

test('computeBuyerScore weights reliability, price and cost', () => {
  const s = computeBuyerScore(base)
  assert.equal(s.reliability, 98)
  assert.equal(s.price, 60.5)   // 50 + 2.1*5
  assert.equal(s.cost, 55)      // 100 - 450000/10000
  assert.equal(s.total, 80.5)   // 98*0.55 + 60.5*0.30 + 55*0.15 = 53.9 + 18.15 + 8.25
})

test('computeBuyerScore clamps extremes and never returns NaN', () => {
  const hi = computeBuyerScore({ reliability: 98, avgPriceVsMarket: '+50%', logisticsCost: 0 })
  assert.equal(hi.price, 100)
  assert.equal(hi.cost, 100)
  const lo = computeBuyerScore({ reliability: 0, avgPriceVsMarket: '-50%', logisticsCost: 2000000 })
  assert.equal(lo.price, 0)
  assert.equal(lo.cost, 0)
  const empty = computeBuyerScore({})
  assert.ok(Number.isFinite(empty.total))
  assert.ok(empty.total >= 0 && empty.total <= 100)
})

test('scoreTier and scoreLabel map thresholds', () => {
  assert.equal(scoreTier(85), 'recommended')
  assert.equal(scoreTier(84.9), 'ok')
  assert.equal(scoreTier(70), 'ok')
  assert.equal(scoreTier(69.9), 'review')
  assert.equal(scoreLabel('recommended'), 'Direkomendasikan')
  assert.equal(scoreLabel('ok'), 'Layak')
  assert.equal(scoreLabel('review'), 'Perlu ditinjau')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/lib/buyerScore.test.js`
Expected: FAIL — cannot find module `./buyerScore.js`.

- [ ] **Step 3: Implement `src/lib/buyerScore.js`**

```js
export function parseVsMarket(text) {
  const n = parseFloat(String(text ?? '').replace('%', ''))
  return Number.isFinite(n) ? n : 0
}
export function clamp(n) {
  return Math.min(100, Math.max(0, n))
}
export function computeBuyerScore(buyer) {
  const reliability = clamp(Number(buyer?.reliability) || 0)
  const price = clamp(50 + parseVsMarket(buyer?.avgPriceVsMarket) * 5)
  const cost = clamp(100 - (Number(buyer?.logisticsCost) || 0) / 10000)
  const total = Math.round((reliability * 0.55 + price * 0.30 + cost * 0.15) * 10) / 10
  return { total, reliability, price, cost }
}
export function scoreTier(total) {
  if (total >= 85) return 'recommended'
  if (total >= 70) return 'ok'
  return 'review'
}
export function scoreLabel(tier) {
  return tier === 'recommended' ? 'Direkomendasikan' : tier === 'ok' ? 'Layak' : 'Perlu ditinjau'
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/lib/buyerScore.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/buyerScore.js src/lib/buyerScore.test.js
git commit -m "feat: add buyer suitability score helper"
```

---

### Task 2: BuyersView filter, cards with score/status, detail panel

**Files:**
- Modify: `src/components/DataViews.jsx` (`BuyersView` only; imports at top)

**Interfaces:**
- Consumes: `computeBuyerScore`, `scoreTier`, `scoreLabel` from `../lib/buyerScore`; buyer shape `{ id, name, city, type, commodities: string[], maxOrderKg, channel, coords: {lat,lng}, reliability, avgPriceVsMarket: string, logisticsCost }`; offer shape with `{ id, buyerId, commodity, volumeKg, status }`.
- Produces: `export function BuyersView({ buyers, offers = [], onOpenOffer, onOpenMap })` — `onOpenOffer(offerId: string)`, `onOpenMap()`.

**Detail panel contract (used by Task 3 via props):**
- Running offers for buyer `b`: `offers.filter(o => o.buyerId === b.id && (o.status === 'pending_approval' || o.status === 'sent'))`.
- "Buat penawaran" → `onOpenOffer(firstRunningOffer.id)` else `onOpenOffer(null)`.
- Offer row click → `onOpenOffer(offer.id)`.
- "Lihat di Peta Rute" → `onOpenMap()`.

- [ ] **Step 1: Implement `BuyersView`** with these parts:
  - Local state: `commodity` ('' = Semua), `query`, `sort` ('score' | 'reliability', default 'score'), `selectedId` (default first buyer by score; keep selection if filtered out).
  - Top bar (`rounded-lg border border-stone-300 bg-white px-4 py-3`): commodity chips from union of `buyers.flatMap(b => b.commodities)` sorted, each a `tap-target` button with `aria-pressed`; a search input `placeholder="Cari nama, kota, atau tipe"`; a sort toggle pair "Skor tertinggi" / "Reliabilitas".
  - Layout: `grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]` — left is card grid (`grid-cols-1 md:grid-cols-2`), right detail panel `lg:sticky lg:top-4` (in a `<aside>`).
  - Cards: `<article>` wrapped in a `<button type="button" aria-current={selected ? 'page' : undefined}>` (or button element with card styling), header shows score badge (`{total.toFixed(1)}` + tier label with green/stone/red classes matching the existing badge style), `dl` becomes 4 columns on `sm+`: Maks Order, Ongkir (`formatRp(b.logisticsCost)`), Ketepatan, vs Acuan. Status chip under chips: `"{n} penawaran berjalan"` or `"Belum ada penawaran"`.
  - Detail panel: when nothing selected show `"Pilih pembeli untuk melihat detail"` in a bordered white card. When selected: name, `{type} ({city})`, channel badge, commodity chips, score breakdown rows (Reliabilitas `{reliability.toFixed(1)}`, Harga vs acuan `{price.toFixed(1)}`, Ongkir `{cost.toFixed(1)}`, total `{total.toFixed(1)} · {label}`), capacity row `Maks order minggu ini: {maxOrderKg} kg`, `Volume penawaran berjalan: {runningKg} kg`, `Sisa kapasitas: {Math.max(0, maxOrderKg - runningKg)} kg`, `Ongkir: {formatRp(logisticsCost)}`, `Koordinat: {lat.toFixed(4)}, {lng.toFixed(4)}`, offer list (id monospace, commodity, volume kg, status) with click → `onOpenOffer(offer.id)`, a "Lihat di Peta Rute" button → `onOpenMap()`, and a "Buat penawaran" button → `onOpenOffer(running[0]?.id ?? null)`.
  - Keep the existing empty-state copy when `buyers.length === 0`; when a filter/search yields no cards but `buyers` is non-empty show `"Tidak ada pembeli yang cocok dengan filter."` and keep the detail panel.
  - Import `formatRp` from `../lib/format` (already exists there — verify; if not, use `formatRp` from format.js's existing export list) and score helpers.

- [ ] **Step 2: Wire in `src/App.jsx`**

- Change `{activeTab === 'buyers' && <BuyersView buyers={buyers} />}` to pass `offers={offers}`, `onOpenOffer={(id) => { if (id) handleSelectOffer(id); setActiveTab('approval') }}`, `onOpenMap={() => setActiveTab('map')}`.
- Note: `ApprovalQueue` uses its own `activeId` default `queue[0]`; `selectedOfferId` is only used by `OverviewTable`. Acceptable per spec ("opens the approval tab for that buyer's latest pending offer" — if ApprovalQueue doesn't honor `selectedOfferId`, add an optional `initialOfferId` prop to `ApprovalQueue` and pass `selectedOfferId` from `App.jsx`; default keeps current behavior).

- [ ] **Step 3: Verify**

Run: `npm run build` → succeeds.
Playwright at 1440×700: click Pembeli tab, assert `text=Direkomendasikan` or a score badge visible, click second card → detail panel name matches; click filter chip "Tomat" → cards filtered; type in search; click "Buat penawaran" → approval tab shown; back to Pembeli → click "Lihat di Peta Rute" → map tab. Also check an offer row click navigates to approval with that offer id visible. At 390×844: detail panel stacks below cards, no new horizontal overflow (`document.documentElement.scrollWidth` not larger than before).

- [ ] **Step 4: Commit**

```bash
git add src/components/DataViews.jsx src/App.jsx
git commit -m "feat: buyer decision panel with score, filters and offer links"
```
