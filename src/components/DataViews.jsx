import { useState } from 'react'
import { formatDateId, formatRp } from '../lib/format'
import { computeBuyerScore, scoreLabel, scoreTier } from '../lib/buyerScore'

export function FarmersView({ farmers }) {
  return (
    <section className="rounded-lg border border-stone-300 bg-white">
      <div className="border-b border-stone-300 px-4 py-4 sm:px-5">
        <h2 className="text-base font-semibold text-[#1C1917]">
          Stok Siap Panen Anggota
        </h2>
        <p className="mt-0.5 text-xs text-[#57534E]">
          Stok tersedia dihitung dari lot panen dikurangi reservasi{' '}
          <code className="font-mono text-[#14532D]">check_farmer_stock()</code>.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-stone-300 bg-[#FAF9F6] text-xs font-semibold text-[#44403C]">
              <th className="px-4 py-3">Kode</th>
              <th className="px-4 py-3">Anggota / Kelompok</th>
              <th className="px-4 py-3">Wilayah</th>
              <th className="px-4 py-3">Komoditas</th>
              <th className="px-4 py-3 text-right">Volume</th>
              <th className="px-4 py-3">Estimasi Panen</th>
              <th className="px-4 py-3">Kualitas</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200 text-xs">
            {farmers.length === 0 && (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-[#57534E]">
                  Belum ada data anggota.
                </td>
              </tr>
            )}
            {farmers.map((f) => (
              <tr key={f.id} className="hover:bg-[#FAF9F6]">
                <td className="px-4 py-3 font-mono font-medium text-[#44403C]">{f.id}</td>
                <td className="px-4 py-3 font-medium text-[#1C1917]">{f.name}</td>
                <td className="px-4 py-3 text-[#292524]">{f.village}</td>
                <td className="px-4 py-3 font-medium text-[#1C1917]">{f.commodity}</td>
                <td className="px-4 py-3 text-right font-mono font-semibold text-[#1C1917] tabular-nums">
                  {f.volumeKg} kg
                </td>
                <td className="px-4 py-3 text-[#292524]">{formatDateId(f.harvestDate)}</td>
                <td className="px-4 py-3">
                  <span className="rounded-sm bg-[#DCFCE7] px-2 py-0.5 font-medium text-[#14532D]">
                    {f.quality}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// `gate_price_low` is still a pending draft in this app (App.jsx PENDING_STATUSES,
// ApprovalQueue's queue filter, backend money.ts), so it counts as running here too.
const RUNNING_OFFER_STATUSES = [
  'pending_approval',
  'gate_price_low',
  'sent',
]
// What the approval queue can actually open; anything else is not reachable there.
const QUEUE_OFFER_STATUSES = ['pending_approval', 'gate_price_low']

const isQueueOffer = (offer) => QUEUE_OFFER_STATUSES.includes(offer?.status)

const TIER_BADGE_CLASS = {
  recommended: 'border-[#166534]/30 bg-[#DCFCE7] text-[#14532D]',
  ok: 'border-stone-300 bg-[#FAF9F6] text-[#292524]',
  review: 'border-[#9F1239]/30 bg-[#FFE4E6] text-[#881337]',
}

const OFFER_STATUS_LABEL = {
  pending_approval: 'Menunggu persetujuan',
  gate_price_low: 'Harga di bawah acuan',
  sent: 'Terkirim',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
}

const offerStatusLabel = (status) => OFFER_STATUS_LABEL[status] || status

function BuyerScoreBadge({ total, tier }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${TIER_BADGE_CLASS[tier]}`}
    >
      <span className="font-mono tabular-nums">{total.toFixed(1)}</span>
      <span>{scoreLabel(tier)}</span>
    </span>
  )
}

function ScoreRow({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <dt className="text-[#44403C]">{label}</dt>
      <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
        {value.toFixed(1)}
      </dd>
    </div>
  )
}

export function BuyersView({
  buyers,
  offers = [],
  onOpenOffer,
  onOpenOfferDetail,
  onOpenMap,
}) {
  const [commodity, setCommodity] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('score')

  const commodityOptions = Array.from(
    new Set(buyers.flatMap((b) => b.commodities ?? [])),
  ).sort((a, b) => a.localeCompare(b, 'id'))

  const ranked = buyers
    .map((buyer) => ({ buyer, score: computeBuyerScore(buyer) }))
    .sort((a, b) =>
      sort === 'reliability'
        ? b.score.reliability - a.score.reliability ||
          b.score.total - a.score.total
        : b.score.total - a.score.total ||
          b.score.reliability - a.score.reliability,
    )

  const needle = query.trim().toLowerCase()
  const visible = ranked.filter(({ buyer }) => {
    const byCommodity =
      commodity === '' || (buyer.commodities ?? []).includes(commodity)
    const byQuery =
      needle === '' ||
      [buyer.name, buyer.city, buyer.type].some((field) =>
        String(field ?? '').toLowerCase().includes(needle),
      )
    return byCommodity && byQuery
  })

  // Default to the top ranked buyer; keep an explicit pick even when a filter hides it.
  // `buyers` arrives after mount, so fall back to the top ranked buyer until a pick is made.
  const [pickedId, setPickedId] = useState(null)
  const selectedId = pickedId ?? ranked[0]?.buyer.id ?? null
  const selectedEntry =
    ranked.find(({ buyer }) => buyer.id === selectedId) ?? null

  const selectedOffers = selectedEntry
    ? offers.filter((o) => o.buyerId === selectedEntry.buyer.id)
    : []
  const selectedQueueOffers = selectedOffers.filter((o) =>
    QUEUE_OFFER_STATUSES.includes(o.status),
  )
  const selectedRunning = selectedOffers.filter((o) =>
    RUNNING_OFFER_STATUSES.includes(o.status),
  )
  const runningKg = selectedRunning.reduce(
    (sum, o) => sum + (Number(o.volumeKg) || 0),
    0,
  )
  // "Buat penawaran" should land on an offer the approval queue can actually open, and only
  // hand off an id when it belongs to this buyer — never another buyer's queue head.
  const ctaOffer = selectedQueueOffers[0] ?? null

  const offersForBuyer = (buyerId) =>
    offers.filter((o) => o.buyerId === buyerId)

  const searchInput = (
    <input
      type="search"
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      aria-label="Cari pembeli"
      placeholder="Cari nama, kota, atau tipe"
      className="min-h-[44px] w-full rounded-md border border-stone-400 bg-white px-3 py-2 text-xs text-[#1C1917] sm:min-h-0"
    />
  )

  const sortToggle = (
    <div
      className="inline-flex shrink-0 rounded-md border border-stone-300 bg-[#FAF9F6] p-0.5"
      role="group"
      aria-label="Urutkan pembeli"
    >
      {[
        { id: 'score', label: 'Skor tertinggi' },
        { id: 'reliability', label: 'Reliabilitas' },
      ].map((option) => {
        const active = sort === option.id
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={active}
            onClick={() => setSort(option.id)}
            className={`tap-target rounded-sm px-2.5 py-1.5 text-xs font-medium transition ${
              active
                ? 'bg-[#164E30] text-white'
                : 'text-[#292524] hover:bg-stone-100'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )

  if (buyers.length === 0) {
    return (
      <p className="rounded-lg border border-stone-300 bg-white px-5 py-10 text-center text-xs text-[#57534E]">
        Belum ada data pembeli.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-stone-300 bg-white px-4 py-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-semibold text-[#44403C]">
              Komoditas
            </span>
            {['', ...commodityOptions].map((option) => {
              const active = commodity === option
              return (
                <button
                  key={option || 'semua'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCommodity(option)}
                  className={`tap-target rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'border-[#164E30] bg-[#ECFDF5] text-[#14532D]'
                      : 'border-stone-300 bg-white text-[#292524] hover:bg-stone-100'
                  }`}
                >
                  {option === '' ? 'Semua' : option}
                </button>
              )
            })}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:justify-end">
            <div className="sm:w-64">{searchInput}</div>
            {sortToggle}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          {visible.length === 0 ? (
            <p className="rounded-lg border border-stone-300 bg-white px-5 py-10 text-center text-xs text-[#57534E]">
              Tidak ada pembeli yang cocok dengan filter.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {visible.map(({ buyer: b, score }) => {
                const tier = scoreTier(score.total)
                const selected = b.id === selectedId
                const running = offersForBuyer(b.id).filter((o) =>
                  RUNNING_OFFER_STATUSES.includes(o.status),
                )
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => setPickedId(b.id)}
                    className={`tap-target h-full w-full rounded-lg border bg-white p-4 text-left transition ${
                      selected
                        ? 'border-[#164E30] ring-2 ring-[#164E30]/25'
                        : 'border-stone-300 hover:border-stone-400 hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-[#1C1917]">
                          {b.name}
                        </h2>
                        <p className="mt-0.5 text-xs text-[#57534E]">
                          {b.type} ({b.city})
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <BuyerScoreBadge total={score.total} tier={tier} />
                        <span className="rounded-sm border border-stone-300 bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] font-medium text-[#292524]">
                          {b.channel}
                        </span>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {(b.commodities ?? []).map((c) => (
                        <span
                          key={c}
                          className="rounded-sm border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs text-[#292524]"
                        >
                          {c}
                        </span>
                      ))}
                      <span
                        className={`rounded-sm px-2 py-0.5 text-[11px] font-medium ${
                          running.length > 0
                            ? 'bg-[#DCFCE7] text-[#14532D]'
                            : 'bg-stone-100 text-[#57534E]'
                        }`}
                      >
                        {running.length > 0
                          ? `${running.length} penawaran berjalan`
                          : 'Belum ada penawaran'}
                      </span>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-stone-200 pt-3 text-xs sm:grid-cols-4">
                      <div>
                        <dt className="text-[#57534E]">Maks Order</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-[#1C1917]">
                          {b.maxOrderKg} kg
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#57534E]">Ongkir</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-[#1C1917]">
                          {formatRp(b.logisticsCost ?? 0)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#57534E]">Ketepatan</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-[#14532D]">
                          {b.reliability}%
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#57534E]">vs Acuan</dt>
                        <dd
                          className={`mt-0.5 font-mono font-semibold ${
                            String(b.avgPriceVsMarket ?? '').startsWith('-')
                              ? 'text-[#881337]'
                              : 'text-[#14532D]'
                          }`}
                        >
                          {b.avgPriceVsMarket}
                        </dd>
                      </div>
                    </dl>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          {selectedEntry === null ? (
            <p className="rounded-lg border border-stone-300 bg-white px-4 py-10 text-center text-xs text-[#57534E]">
              Pilih pembeli untuk melihat detail
            </p>
          ) : (
            <section className="rounded-lg border border-stone-300 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#1C1917]">
                    {selectedEntry.buyer.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    {selectedEntry.buyer.type} ({selectedEntry.buyer.city})
                  </p>
                </div>
                <span className="shrink-0 rounded-sm border border-stone-300 bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] font-medium text-[#292524]">
                  {selectedEntry.buyer.channel}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {(selectedEntry.buyer.commodities ?? []).map((c) => (
                  <span
                    key={c}
                    className="rounded-sm border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs text-[#292524]"
                  >
                    {c}
                  </span>
                ))}
              </div>

              <h3 className="mt-4 text-xs font-semibold text-[#44403C]">
                Rincian Skor
              </h3>
              <dl className="mt-2 divide-y divide-stone-200 rounded-md border border-stone-300 text-xs">
                <ScoreRow
                  label="Reliabilitas"
                  value={selectedEntry.score.reliability}
                />
                <ScoreRow
                  label="Harga vs acuan"
                  value={selectedEntry.score.price}
                />
                <ScoreRow label="Ongkir" value={selectedEntry.score.cost} />
                <div className="flex items-center justify-between gap-2 bg-[#FAF9F6] px-3 py-2">
                  <dt className="font-semibold text-[#1C1917]">Skor total</dt>
                  <dd className="font-mono text-sm font-semibold text-[#14532D] tabular-nums">
                    {selectedEntry.score.total.toFixed(1)} ·{' '}
                    {scoreLabel(scoreTier(selectedEntry.score.total))}
                  </dd>
                </div>
              </dl>

              <dl className="mt-3 divide-y divide-stone-200 rounded-md border border-stone-300 text-xs">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-[#44403C]">Maks order minggu ini</dt>
                  <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                    {selectedEntry.buyer.maxOrderKg} kg
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-[#44403C]">Volume penawaran berjalan</dt>
                  <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                    {runningKg} kg
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-[#44403C]">Sisa kapasitas</dt>
                  <dd className="font-mono font-medium text-[#14532D] tabular-nums">
                    {Math.max(
                      0,
                      (Number(selectedEntry.buyer.maxOrderKg) || 0) - runningKg,
                    )}{' '}
                    kg
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-[#44403C]">Ongkir</dt>
                  <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                    {formatRp(selectedEntry.buyer.logisticsCost ?? 0)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="text-[#44403C]">Koordinat</dt>
                  <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                    {Number(selectedEntry.buyer.coords?.lat ?? 0).toFixed(4)},{' '}
                    {Number(selectedEntry.buyer.coords?.lng ?? 0).toFixed(4)}
                  </dd>
                </div>
              </dl>

              <h3 className="mt-4 text-xs font-semibold text-[#44403C]">
                Penawaran Pembeli Ini
              </h3>
              {selectedOffers.length === 0 ? (
                <p className="mt-2 text-xs text-[#57534E]">
                  Belum ada penawaran untuk pembeli ini.
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {selectedOffers.map((offer) => {
                    // The approval queue only opens pending drafts (pending_approval /
                    // gate_price_low), so sent/rejected rows must not hand off an id there —
                    // they route to the overview table, which honours any offer id.
                    const queueable = isQueueOffer(offer)
                    return (
                      <li key={offer.id}>
                        <button
                          type="button"
                          onClick={() =>
                            queueable
                              ? onOpenOffer?.(offer.id)
                              : onOpenOfferDetail?.(offer.id)
                          }
                          title={
                            queueable
                              ? 'Buka di antrean persetujuan'
                              : 'Buka di daftar penawaran (Ringkasan)'
                          }
                          className="tap-target flex w-full items-center justify-between gap-2 rounded-md border border-stone-300 bg-[#FAF9F6] px-3 py-2 text-left text-xs transition hover:border-[#164E30] hover:bg-[#ECFDF5]"
                        >
                          <span className="min-w-0">
                            <span className="block font-mono text-[11px] font-semibold text-[#44403C]">
                              {offer.id}
                            </span>
                            <span className="block truncate text-[#1C1917]">
                              {offer.commodity} · {offer.volumeKg} kg
                            </span>
                          </span>
                          <span className="shrink-0 rounded-sm bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-[#292524]">
                            {offerStatusLabel(offer.status)}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onOpenMap?.()}
                  className="tap-target inline-flex flex-1 items-center justify-center rounded-md border border-stone-400 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
                >
                  Lihat di Peta Rute
                </button>
                <button
                  type="button"
                  onClick={() => onOpenOffer?.(ctaOffer?.id ?? null)}
                  className="tap-target inline-flex flex-1 items-center justify-center rounded-md bg-[#164E30] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14532D]"
                >
                  Buat penawaran
                </button>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}

export function LogsView({ logs }) {
  const badgeStyle = (type) => {
    if (type === 'approved') return 'bg-[#DCFCE7] text-[#14532D] border-[#166534]/30'
    if (type === 'warning') return 'bg-[#FFE4E6] text-[#881337] border-[#9F1239]/30'
    if (type === 'gate') return 'bg-[#FEF3C7] text-[#78350F] border-[#B45309]/40'
    if (type === 'plan') return 'bg-stone-200 text-[#1C1917] border-stone-400'
    return 'bg-[#FAF9F6] text-[#292524] border-stone-300'
  }

  return (
    <section className="rounded-lg border border-stone-300 bg-white">
      <div className="border-b border-stone-300 px-4 py-4 sm:px-5">
        <h2 className="text-base font-semibold text-[#1C1917]">
          Log Eksekusi dan Audit Keputusan
        </h2>
        <p className="mt-0.5 text-xs text-[#57534E]">
          Setiap pemanggilan alat agen dan keputusan pengurus dicatat berurutan.
        </p>
      </div>
      {logs.length === 0 ? (
        <p className="px-5 py-10 text-center text-xs text-[#57534E]">
          Belum ada catatan aktivitas. Jalankan agen atau tinjau penawaran untuk mulai mencatat.
        </p>
      ) : (
        <ol className="divide-y divide-stone-200">
          {logs.map((log) => (
            <li
              key={log.id}
              className="flex flex-wrap items-center gap-2.5 px-4 py-3 text-xs sm:px-5"
            >
              <span className="font-mono text-[11px] text-[#44403C]">
                {log.time}
              </span>
              <span
                className={`rounded-sm border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle(
                  log.type,
                )}`}
              >
                {log.actor}
              </span>
              <span className="font-mono font-semibold text-[#1C1917]">
                #{log.offerId}
              </span>
              <span className="text-[#292524]">{log.action}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
