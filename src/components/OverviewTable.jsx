import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  XCircle,
  ChevronRight,
} from 'lucide-react'
import { formatRp, getPriceDiff } from '../lib/format'

function StatusBadge({ status }) {
  if (status === 'pending_approval') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#B45309]/40 bg-[#FEF3C7] px-2 py-0.5 text-xs font-medium text-[#78350F]">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Menunggu Izin
      </span>
    )
  }
  if (status === 'gate_price_low') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#9F1239]/40 bg-[#FFE4E6] px-2 py-0.5 text-xs font-medium text-[#881337]">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Gate Harga
      </span>
    )
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-stone-400 bg-stone-200 px-2 py-0.5 text-xs font-medium text-stone-800">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Ditolak
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-[#166534]/35 bg-[#DCFCE7] px-2 py-0.5 text-xs font-medium text-[#14532D]">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Terkirim
    </span>
  )
}

export default function OverviewTable({
  offers,
  searchQuery,
  onClearSearch,
  onSelectOffer,
  selectedOfferId,
  onApprove,
  onReject,
  onOpenApprovalTab,
  onOpenGraphTab,
}) {
  const [filterCommodity, setFilterCommodity] = useState('Semua')
  const [drawerTab, setDrawerTab] = useState('ringkasan')

  // Escape closes the slide-over inspector drawer for keyboard users.
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape' && selectedOfferId) {
        onSelectOffer(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedOfferId, onSelectOffer])

  const pendingOffers = offers.filter(
    (o) => o.status === 'pending_approval' || o.status === 'gate_price_low',
  )
  const sentOffers = offers.filter((o) => o.status === 'sent')
  const totalNetPetani = offers
    .filter((o) => o.status !== 'rejected')
    .reduce((sum, o) => sum + (o.offerPrice * o.volumeKg - o.logisticsCost), 0)
  const totalPendingValue = pendingOffers.reduce(
    (sum, o) => sum + o.offerPrice * o.volumeKg,
    0,
  )

  const filtered = offers.filter((o) => {
    const matchCommodity =
      filterCommodity === 'Semua' || o.commodity === filterCommodity
    const q = searchQuery.toLowerCase().trim()
    const matchSearch =
      !q ||
      o.id.toLowerCase().includes(q) ||
      o.commodity.toLowerCase().includes(q) ||
      o.buyer.toLowerCase().includes(q) ||
      o.city.toLowerCase().includes(q)
    return matchCommodity && matchSearch
  })

  const selectedOffer = offers.find((o) => o.id === selectedOfferId) || null

  function handleResetFilters() {
    setFilterCommodity('Semua')
    onClearSearch()
  }

  return (
    <div className="space-y-6">
      {/* Primary operational focus strip: the decision queue leads, totals support */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-lg border border-[#B45309]/40 bg-[#FFFBEB] p-4">
          <p className="text-xs font-semibold text-[#78350F]">
            Menunggu Persetujuan Pengurus
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#451A03] tabular-nums">
            {pendingOffers.length} draf penawaran
          </p>
          <p className="mt-1 text-xs text-[#78350F]">
            Nilai bruto {formatRp(totalPendingValue)}.{' '}
            <button
              type="button"
              onClick={onOpenApprovalTab}
              className="font-semibold underline underline-offset-2 hover:text-[#451A03]"
            >
              Buka antrean persetujuan
            </button>
          </p>
        </div>

        <div className="rounded-lg border border-stone-300 bg-white p-4">
          <p className="text-xs font-medium text-[#44403C]">
            Estimasi Pendapatan Bersih Anggota
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {formatRp(totalNetPetani)}
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Dihitung setelah potongan ongkos kirim dari{' '}
            {offers.filter((o) => o.status !== 'rejected').length} penawaran aktif.
          </p>
        </div>

        <div className="rounded-lg border border-stone-300 bg-white p-4 md:col-span-2 xl:col-span-1">
          <p className="text-xs font-medium text-[#44403C]">
            Penawaran Terkirim ke Pembeli
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {sentOffers.length} kontrak
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Seluruh pengiriman melalui persetujuan pengurus terlebih dahulu.
          </p>
        </div>
      </div>

      {/* Main offer table + inspector drawer */}
      <div className="flex flex-col gap-5 xl:flex-row">
        <section className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white">
          <div className="flex flex-col gap-3 border-b border-stone-300 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <h2 className="text-base font-semibold text-[#1C1917]">
                Daftar Penawaran Panen
              </h2>
              <p className="mt-0.5 text-xs text-[#57534E]">
                Pilih satu baris untuk membuka rincian hitungan, trace alat, dan draf pesan.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenGraphTab}
              className="tap-target inline-flex items-center justify-center rounded-md bg-[#164E30] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#14532D]"
            >
              Jalankan Agen
            </button>
          </div>

          <div
            className="flex flex-wrap gap-1.5 border-b border-stone-200 bg-[#FAF9F6] px-4 py-2.5 sm:px-5"
            role="group"
            aria-label="Filter komoditas"
          >
            {['Semua', 'Cabai Rawit Merah', 'Bawang Merah', 'Tomat', 'Beras'].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setFilterCommodity(item)}
                aria-pressed={filterCommodity === item}
                className={`tap-target rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                  filterCommodity === item
                    ? 'border-[#164E30] bg-[#164E30] text-white'
                    : 'border-stone-300 bg-white text-[#292524] hover:bg-stone-100'
                }`}
              >
                {item}
              </button>
            ))}
          </div>

          {offers.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#1C1917]">
                Belum ada penawaran panen.
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                Jalankan agen untuk membuat draf penawaran pertama dari stok dan harga pasar yang tersedia.
              </p>
              <button
                type="button"
                onClick={onOpenGraphTab}
                className="tap-target mt-4 rounded-md bg-[#164E30] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14532D]"
              >
                Jalankan Agen
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#1C1917]">
                Tidak ada penawaran yang cocok dengan filter saat ini.
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                Ubah kata kunci pencarian atau tampilkan semua komoditas untuk melihat kembali daftar.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="tap-target mt-4 rounded-md border border-stone-400 bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
              >
                Tampilkan semua penawaran
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-300 bg-[#FAF9F6] text-xs font-semibold text-[#44403C]">
                    <th className="px-4 py-3">Kode</th>
                    <th className="px-4 py-3">Komoditas</th>
                    <th className="px-4 py-3">Pembeli</th>
                    <th className="px-4 py-3 text-right">Volume</th>
                    <th className="px-4 py-3 text-right">Harga/kg</th>
                    <th className="px-4 py-3 text-right">Selisih Acuan</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-3 py-3"><span className="sr-only">Rincian</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {filtered.map((offer) => {
                    const { pct } = getPriceDiff(offer)
                    const isSelected = selectedOfferId === offer.id
                    return (
                      <tr
                        key={offer.id}
                        onClick={() => onSelectOffer(offer.id)}
                        className={`cursor-pointer transition ${
                          isSelected ? 'bg-[#ECFDF5]' : 'hover:bg-[#FAF9F6]'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#292524]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onSelectOffer(offer.id)
                            }}
                            className="underline-offset-2 hover:underline"
                          >
                            #{offer.id}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-sm font-medium text-[#1C1917]">
                          {offer.commodity}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm font-medium text-[#1C1917]">
                            {offer.buyer}
                          </div>
                          <div className="text-xs text-[#57534E]">
                            {offer.city} ({offer.channel})
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#1C1917] tabular-nums">
                          {offer.volumeKg} kg
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
                          {formatRp(offer.offerPrice)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`rounded-sm px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${
                              pct > 0
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : pct < 0
                                  ? 'bg-[#FFE4E6] text-[#881337]'
                                  : 'bg-stone-200 text-stone-800'
                            }`}
                          >
                            {pct > 0 ? '+' : ''}
                            {pct.toFixed(1)}%
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={offer.status} />
                        </td>
                        <td className="px-3 py-3 text-[#44403C]">
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selectedOffer && (
          <aside
            className="w-full shrink-0 rounded-lg border border-stone-300 bg-white xl:w-[370px]"
            aria-label={`Rincian penawaran ${selectedOffer.id}`}
          >
            <div className="flex items-start justify-between gap-2 border-b border-stone-200 px-4 py-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#44403C]">
                    #{selectedOffer.id}
                  </span>
                  <StatusBadge status={selectedOffer.status} />
                </div>
                <h3 className="mt-1.5 text-sm font-semibold text-[#1C1917]">
                  {selectedOffer.commodity}: {selectedOffer.buyer}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectOffer(null)}
                aria-label="Tutup panel rincian"
                className="tap-target flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-stone-300 text-[#292524] hover:bg-stone-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex border-b border-stone-200 px-2 text-xs font-semibold" role="tablist">
              {[
                ['ringkasan', 'Ringkasan'],
                ['trace', 'Trace Agen'],
                ['pesan', 'Draf Pesan'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === key}
                  onClick={() => setDrawerTab(key)}
                  className={`tap-target border-b-2 px-3 py-2.5 transition ${
                    drawerTab === key
                      ? 'border-[#164E30] text-[#164E30]'
                      : 'border-transparent text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="p-4">
              {drawerTab === 'ringkasan' && (
                <div className="space-y-3 text-xs">
                  <dl className="divide-y divide-stone-200 rounded-md border border-stone-300">
                    <div className="flex justify-between gap-3 px-3 py-2.5">
                      <dt className="text-[#57534E]">Pembeli</dt>
                      <dd className="text-right font-medium text-[#1C1917]">{selectedOffer.buyer}</dd>
                    </div>
                    <div className="flex justify-between gap-3 px-3 py-2.5">
                      <dt className="text-[#57534E]">Volume</dt>
                      <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                        {selectedOffer.volumeKg} kg
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 px-3 py-2.5">
                      <dt className="text-[#57534E]">Harga Usulan</dt>
                      <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                        {formatRp(selectedOffer.offerPrice)}/kg
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 px-3 py-2.5">
                      <dt className="text-[#57534E]">Ongkos Kirim</dt>
                      <dd className="font-mono text-[#881337] tabular-nums">
                        -{formatRp(selectedOffer.logisticsCost)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 bg-[#ECFDF5] px-3 py-2.5">
                      <dt className="font-semibold text-[#14532D]">Net Petani</dt>
                      <dd className="font-mono font-semibold text-[#14532D] tabular-nums">
                        {formatRp(
                          selectedOffer.offerPrice * selectedOffer.volumeKg -
                            selectedOffer.logisticsCost,
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="rounded-md border border-stone-300 bg-[#FAF9F6] p-3 text-[#292524]">
                    <p className="font-semibold text-[#1C1917]">Catatan Alokasi Agen</p>
                    <p className="mt-1 leading-relaxed">{selectedOffer.splitNote}</p>
                  </div>

                  <button
                    type="button"
                    onClick={onOpenGraphTab}
                    className="tap-target w-full rounded-md border border-stone-400 bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
                  >
                    Buka di Grafik Alur Agen
                  </button>
                </div>
              )}

              {drawerTab === 'trace' && (
                <ol className="space-y-2.5">
                  {selectedOffer.trace.map((step) => (
                    <li
                      key={step.id}
                      className={`rounded-md border p-2.5 text-xs ${
                        step.status === 'warning'
                          ? 'border-[#9F1239]/40 bg-[#FFF1F2]'
                          : 'border-stone-300 bg-[#FAF9F6]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`break-all font-mono text-[11px] font-semibold ${
                            step.status === 'warning'
                              ? 'text-[#881337]'
                              : 'text-[#14532D]'
                          }`}
                        >
                          {step.tool}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[#44403C]">
                          {step.durationMs}ms
                        </span>
                      </div>
                      <p className="mt-1 text-[#292524]">{step.result}</p>
                    </li>
                  ))}
                </ol>
              )}

              {drawerTab === 'pesan' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#44403C]">
                    <span>Kanal: {selectedOffer.channel}</span>
                    <span>Terkirim setelah disetujui</span>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-md border border-stone-300 bg-[#FAF9F6] p-3 font-sans text-xs leading-relaxed text-[#1C1917]">
                    {selectedOffer.messageDraft}
                  </pre>
                </div>
              )}
            </div>

            {(selectedOffer.status === 'pending_approval' ||
              selectedOffer.status === 'gate_price_low') && (
              <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 px-4 py-3">
                <button
                  type="button"
                  onClick={() => onApprove(selectedOffer.id)}
                  className="tap-target flex-1 rounded-md bg-[#164E30] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#14532D]"
                >
                  Setujui & Kirim
                </button>
                <button
                  type="button"
                  onClick={onOpenApprovalTab}
                  className="tap-target rounded-md border border-stone-400 bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
                >
                  Ubah
                </button>
                <button
                  type="button"
                  onClick={() => onReject(selectedOffer.id)}
                  className="tap-target rounded-md border border-[#9F1239]/40 bg-[#FFF1F2] px-3 py-2 text-xs font-semibold text-[#881337] hover:bg-[#FFE4E6]"
                >
                  Tolak
                </button>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
