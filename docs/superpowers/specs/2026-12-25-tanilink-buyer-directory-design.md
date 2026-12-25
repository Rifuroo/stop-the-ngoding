# Buyer Directory Decision Panel Design

Date: 25 December 2026
Status: waiting for user approval

## Intent

Turn the read-only `Pembeli` tab into a decision tool for cooperative staff: see which
buyers are worth sending the next harvest offer to, and act on it from the same page.

## Scope

Only the `Pembeli` tab. No backend or database changes: `/api/buyers` already returns
`coords`, `reliability`, `avgPriceVsMarket`, `logisticsCost`, `maxOrderKg`, `channel`,
`commodities`, and `/api/offers` already returns `buyerId` per offer.

## Behaviour

### Suitability score (client-side)

Each buyer gets a single `skor` 0–100 that ranks them for the cooperative:

```
skor = reliability * 0.55
     + priceBonus  * 0.30     // priceBonus = clamp(50 + avgPriceVsMarket% * 5, 0, 100)
     + costBonus   * 0.15     // costBonus  = clamp(100 - (logisticsCost / 10000), 0, 100)
```

`avgPriceVsMarket` is parsed from the existing string (`"+2.1%"` → `2.1`).
Badge tiers: `≥ 85` "Direkomendasikan" (green), `70–84` "Layak" (stone), `< 70` "Perlu ditinjau" (red).
The score is explained in the detail panel as three labelled components (Reliabilitas,
Harga vs acuan, Ongkir) so the number is not a black box. Rounded to 1 decimal.

### Layout

- Top bar: commodity filter chips (all commodities that appear in any buyer, plus "Semua"),
  a search box (name / city / type), and a sort toggle "Skor tertinggi" (default) / "Reliabilitas".
  The existing page search in `App.jsx` is overview-only — this filter is local to the tab.
- Left: the existing buyer cards, now with:
  - score badge in the header,
  - an `Ongkir` cell added to the `dl` (4 columns on `sm+`),
  - an offer-status chip (`1 penawaran berjalan` / `Belum ada penawaran`) derived from
    `offers` where `buyerId === buyer.id` and `status` in `pending_approval`/`sent`,
  - whole card is a button (`aria-current` when selected) → selects the buyer.
- Right: sticky detail panel (same 2-col split as `ApprovalQueue`: stacking on mobile,
  `lg:grid-cols-[minmax(0,1fr)_360px]` on desktop). Contains:
  - name, type, city, channel badge, commodity chips,
  - score breakdown (3 rows + total),
  - capacity: `Maks order minggu ini` vs `Volume penawaran berjalan` with remaining kg,
  - logistics cost, coords (lat/lng, 4 decimals),
  - list of that buyer's offers (id, commodity, volume, status) — each row clicks through to
    the `approval` tab with that offer selected (`onGoToApproval(offerId)`),
  - actions: `Lihat di Peta Rute` (opens the map tab) and `Buat penawaran` (opens the approval
    tab for that buyer's latest pending offer, or the approval tab if none).

### Wiring in `App.jsx`

`BuyersView` gets `offers` and two callbacks: `onOpenOffer(offerId)` (sets
`selectedOfferId` + `activeTab = 'approval'`) and `onOpenMap()`. No new global state.

### Edge cases

- No buyers / no search match → existing empty-state copy; detail panel shows a placeholder
  ("Pilih pembeli untuk melihat detail") when nothing is selected.
- Buyer with no offers → status chip "Belum ada penawaran"; "Buat penawaran" just goes to the
  approval tab.
- `logisticsCost` missing/0 → cost component clamps to 100, still shown as `Rp 0`.
- Selecting a buyer that the filter hides keeps the selection (detail panel still shows it).

## Verification

- `npm run build`, and Playwright at 1440×700 and 390×844: select a buyer, open an offer from
  the detail panel, open the map, filter by commodity, search, and check the mobile layout
  stacks without horizontal overflow introduced by this page.
- No backend changes → no backend tests needed.
