import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  ShieldAlert,
  AlertTriangle,
  Pencil,
  Send,
  XCircle,
  Clock,
  Check,
} from 'lucide-react'
import { formatDateId, formatRp, getPriceDiff } from '../lib/format'

export default function ApprovalQueue({
  offers,
  onApprove,
  onReject,
  onUpdateOffer,
  onOpenGraphTab,
  initialOfferId = null,
}) {
  const queue = offers.filter(
    (o) => o.status === 'pending_approval' || o.status === 'gate_price_low',
  )
  // Honour a cross-tab hand-off (e.g. an offer picked in the buyer panel) when it is
  // actually in the queue; otherwise keep the existing "first queue item" default.
  const handOffId = queue.some((o) => o.id === initialOfferId)
    ? initialOfferId
    : null
  // `initialOfferId === ''` is the buyer panel's explicit "this buyer has no queued
  // offer" signal: show a neutral empty state instead of another buyer's queue head.
  const noOfferHandOff = initialOfferId === ''
  const [activeId, setActiveId] = useState(
    noOfferHandOff ? null : handOffId || queue[0]?.id || offers[0]?.id,
  )
  const [noOfferRequested, setNoOfferRequested] = useState(noOfferHandOff)
  const lastHandOff = useRef(handOffId)
  const [isEditing, setIsEditing] = useState(false)
  const [editPrice, setEditPrice] = useState('')
  const [editVolume, setEditVolume] = useState('')
  const [editError, setEditError] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [showRejectBox, setShowRejectBox] = useState(false)

  // Follow later hand-offs while the tab stays mounted; a repeat hand-off never
  // overrides the reviewer's own recent J/K navigation.
  useEffect(() => {
    if (handOffId && handOffId !== lastHandOff.current) {
      lastHandOff.current = handOffId
      setNoOfferRequested(false)
      setActiveId(handOffId)
    }
  }, [handOffId])

  // Track the explicit empty hand-off, including a repeat of the same one.
  useEffect(() => {
    setNoOfferRequested(noOfferHandOff)
  }, [noOfferHandOff])

  const activeOffer = noOfferRequested
    ? null
    : queue.find((o) => o.id === activeId) || queue[0] || null

  useEffect(() => {
    if (activeOffer) {
      setEditPrice(String(activeOffer.offerPrice))
      setEditVolume(String(activeOffer.volumeKg))
      setEditError('')
      setIsEditing(false)
      setShowRejectBox(false)
      setRejectReason('')
    }
  }, [activeOffer?.id])

  // Ignore single-key shortcuts while typing inside form fields.
  useEffect(() => {
    function handleKeyDown(e) {
      const tag = e.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || !activeOffer) {
        return
      }
      const key = e.key.toLowerCase()
      if (key === 'a' && !isEditing && !showRejectBox) {
        e.preventDefault()
        onApprove(activeOffer.id)
      } else if (key === 'e') {
        e.preventDefault()
        setIsEditing((prev) => !prev)
        setShowRejectBox(false)
      } else if (key === 'r' && !isEditing) {
        e.preventDefault()
        setShowRejectBox((prev) => !prev)
      } else if (key === 'escape') {
        setIsEditing(false)
        setShowRejectBox(false)
      } else if (key === 'j' && queue.length > 1) {
        const idx = queue.findIndex((o) => o.id === activeOffer.id)
        setActiveId(queue[(idx + 1) % queue.length].id)
      } else if (key === 'k' && queue.length > 1) {
        const idx = queue.findIndex((o) => o.id === activeOffer.id)
        setActiveId(queue[(idx - 1 + queue.length) % queue.length].id)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeOffer, isEditing, showRejectBox, queue, onApprove])

  function handleSaveEdit(e) {
    e.preventDefault()
    if (!activeOffer) return
    const nextPrice = Number(editPrice)
    const nextVolume = Number(editVolume)
    if (!Number.isFinite(nextPrice) || nextPrice < 1000) {
      setEditError('Masukkan harga minimal Rp 1.000 per kg.')
      return
    }
    if (!Number.isFinite(nextVolume) || nextVolume < 10) {
      setEditError('Masukkan volume minimal 10 kg.')
      return
    }
    setEditError('')
    onUpdateOffer(activeOffer.id, {
      offerPrice: Math.round(nextPrice),
      volumeKg: Math.round(nextVolume),
    })
    setIsEditing(false)
  }

  function handleConfirmReject() {
    if (!activeOffer) return
    onReject(
      activeOffer.id,
      rejectReason.trim() || 'Ditolak oleh pengurus koperasi',
    )
    setShowRejectBox(false)
    setRejectReason('')
  }

  if (!activeOffer) {
    const noOffers = offers.length === 0
    const noQueuedForBuyer = noOfferRequested && queue.length > 0
    return (
      <section className="rounded-lg border border-stone-300 bg-white px-6 py-16 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#DCFCE7] text-[#14532D]">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-[#1C1917]">
          {noOffers
            ? 'Belum ada penawaran untuk disetujui'
            : noQueuedForBuyer
              ? 'Pembeli ini belum punya penawaran di antrean'
              : 'Semua antrean persetujuan sudah selesai'}
        </h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-[#57534E]">
          {noOffers
            ? 'Database penawaran masih kosong. Jalankan agen setelah data referensi (komoditas, stok, pembeli) tersedia.'
            : noQueuedForBuyer
              ? `Tidak ada draf penawaran yang tertahan untuk pembeli ini. Antrean masih berisi ${queue.length} draf pembeli lain.`
              : 'Tidak ada draf penawaran yang tertahan saat ini. Anda dapat membuat draf baru dengan menjalankan agen.'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {noQueuedForBuyer && (
            <button
              type="button"
              onClick={() => {
                setNoOfferRequested(false)
                setActiveId(queue[0].id)
              }}
              className="tap-target rounded-md border border-stone-400 bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
            >
              Buka antrean ({queue.length})
            </button>
          )}
          <button
            type="button"
            onClick={onOpenGraphTab}
            className="tap-target rounded-md bg-[#164E30] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#14532D]"
          >
            Jalankan Agen
          </button>
        </div>
      </section>
    )
  }

  const { diff, pct } = getPriceDiff(activeOffer)
  const gross = activeOffer.offerPrice * activeOffer.volumeKg
  const net = gross - activeOffer.logisticsCost
  const isRisk = activeOffer.offerPrice < activeOffer.marketRefPrice

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-300 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold text-[#44403C]">
            Antrean ({queue.length})
          </span>
          {queue.map((item) => {
            const active = item.id === activeOffer.id
            const low = item.status === 'gate_price_low'
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveId(item.id)}
                aria-pressed={active}
                className={`tap-target inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-[#164E30] bg-[#ECFDF5] text-[#14532D]'
                    : 'border-stone-300 bg-white text-[#292524] hover:bg-stone-100'
                }`}
              >
                {low ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#881337]" aria-hidden="true" />
                ) : (
                  <Clock className="h-3.5 w-3.5 text-[#78350F]" aria-hidden="true" />
                )}
                <span className="font-mono font-semibold">#{item.id}</span>
                <span>{item.commodity}</span>
                <span className="text-[#57534E]">({item.volumeKg} kg)</span>
              </button>
            )
          })}
        </div>

        <p className="hidden text-xs text-[#44403C] md:block">
          Keyboard:{' '}
          <kbd className="rounded-sm border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-[11px]">
            J/K
          </kbd>{' '}
          pindah,{' '}
          <kbd className="rounded-sm border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-[11px]">
            A
          </kbd>{' '}
          setujui,{' '}
          <kbd className="rounded-sm border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-[11px]">
            E
          </kbd>{' '}
          ubah,{' '}
          <kbd className="rounded-sm border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-[11px]">
            R
          </kbd>{' '}
          tolak
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <section className="rounded-lg border border-stone-300 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#44403C]">
                    #{activeOffer.id}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-sm border border-[#B45309]/40 bg-[#FEF3C7] px-2 py-0.5 text-xs font-medium text-[#78350F]">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    Menunggu Persetujuan
                  </span>
                </div>
                <h2 className="mt-2 text-lg font-semibold text-[#1C1917]">
                  {activeOffer.buyer}: {activeOffer.commodity} {activeOffer.volumeKg} kg
                </h2>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  Jadwal kirim: {formatDateId(activeOffer.deliveryDate)}. Tujuan: {activeOffer.city}. Kanal: {activeOffer.channel}.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold ${
                  isRisk
                    ? 'border-[#9F1239]/40 bg-[#FFE4E6] text-[#881337]'
                    : 'border-[#166534]/35 bg-[#DCFCE7] text-[#14532D]'
                }`}
              >
                {isRisk ? (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Risiko harga: {isRisk ? 'Tinggi (di bawah acuan)' : 'Rendah'}
              </span>
            </div>

            <div className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-[#44403C]">
                Perbandingan Harga Acuan dan Usulan Agen
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-stone-300 bg-[#FAF9F6] p-4">
                  <span className="text-xs text-[#57534E]">
                    Harga Acuan Pasar (Nasional)
                  </span>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#292524] tabular-nums">
                    {formatRp(activeOffer.marketRefPrice)}
                    <span className="text-sm font-normal text-[#57534E]">/kg</span>
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Referensi harga pasar terbaru
                  </p>
                </div>

                <div
                  className={`rounded-md border p-4 ${
                    isRisk
                      ? 'border-[#9F1239]/40 bg-[#FFF1F2]'
                      : 'border-[#166534]/35 bg-[#ECFDF5]'
                  }`}
                >
                  <span
                    className={`text-xs font-semibold ${
                      isRisk ? 'text-[#881337]' : 'text-[#14532D]'
                    }`}
                  >
                    Usulan Agen TaniLink
                  </span>
                  <p
                    className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                      isRisk ? 'text-[#4C0519]' : 'text-[#052E16]'
                    }`}
                  >
                    {formatRp(activeOffer.offerPrice)}
                    <span className="text-sm font-normal">/kg</span>
                  </p>
                  <span
                    className={`mt-1.5 inline-flex rounded-sm px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                      isRisk
                        ? 'bg-[#FFE4E6] text-[#881337]'
                        : 'bg-[#DCFCE7] text-[#14532D]'
                    }`}
                  >
                    {diff >= 0 ? '+' : ''}
                    {formatRp(diff)} ({pct >= 0 ? '+' : ''}
                    {pct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>

            {isEditing && (
              <form
                onSubmit={handleSaveEdit}
                className="mt-4 rounded-md border border-stone-400 bg-[#FAF9F6] p-4"
              >
                <p className="text-xs font-semibold text-[#1C1917]">
                  Koreksi Manual Pengurus
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[#292524]">
                    Harga per kg (Rp)
                    <input
                      type="number"
                      min="1000"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-md border border-stone-400 bg-white px-3 py-2 font-mono text-sm text-[#1C1917]"
                    />
                  </label>
                  <label className="text-xs font-medium text-[#292524]">
                    Volume (kg)
                    <input
                      type="number"
                      min="10"
                      value={editVolume}
                      onChange={(e) => setEditVolume(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-md border border-stone-400 bg-white px-3 py-2 font-mono text-sm text-[#1C1917]"
                    />
                  </label>
                </div>
                {editError && (
                  <p role="alert" className="mt-2 text-xs font-medium text-[#881337]">
                    {editError}
                  </p>
                )}
                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="tap-target rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-[#292524] hover:bg-stone-100"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="tap-target rounded-md bg-[#164E30] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14532D]"
                  >
                    Simpan Koreksi
                  </button>
                </div>
              </form>
            )}

            <dl className="mt-5 divide-y divide-stone-200 rounded-md border border-stone-300 text-sm">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <dt className="text-[#44403C]">Volume dialokasikan</dt>
                <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                  {activeOffer.volumeKg} kg
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <dt className="text-[#44403C]">Nilai bruto kontrak</dt>
                <dd className="font-mono font-medium text-[#1C1917] tabular-nums">
                  {formatRp(gross)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                <dt className="text-[#44403C]">Estimasi ongkos kirim</dt>
                <dd className="font-mono font-medium text-[#881337] tabular-nums">
                  -{formatRp(activeOffer.logisticsCost)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 bg-[#ECFDF5] px-4 py-3">
                <dt className="font-semibold text-[#14532D]">
                  Pendapatan bersih anggota
                </dt>
                <dd className="font-mono text-base font-semibold text-[#14532D] tabular-nums">
                  {formatRp(net)}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-lg border border-stone-300 bg-white p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-[#1C1917]">
              Alasan Agen Mengusulkan Penawaran Ini
            </h3>
            <ul className="mt-3 space-y-2.5">
              {activeOffer.reasons.map((r, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 text-xs leading-relaxed text-[#292524]"
                >
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-[#DCFCE7] text-[#14532D]">
                    <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
                  </span>
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="space-y-4 lg:col-span-5">
          <section className="rounded-lg border border-stone-300 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#1C1917]">
                Jejak Eksekusi Alat
              </h3>
              <span className="font-mono text-xs text-[#44403C]">
                {activeOffer.trace.reduce((s, t) => s + t.durationMs, 0)} ms
              </span>
            </div>
            <ol className="mt-3 space-y-2">
              {activeOffer.trace.map((step) => (
                <li
                  key={step.id}
                  className={`rounded-md border px-3 py-2 text-xs ${
                    step.status === 'warning'
                      ? 'border-[#9F1239]/40 bg-[#FFF1F2]'
                      : 'border-stone-200 bg-[#FAF9F6]'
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
                  <p className="mt-0.5 text-xs text-[#292524]">{step.result}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-lg border border-stone-300 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#1C1917]">
                Pratinjau Pesan ({activeOffer.channel})
              </h3>
              <span className="rounded-sm bg-[#DCFCE7] px-2 py-0.5 text-xs font-medium text-[#14532D]">
                Siap kirim
              </span>
            </div>
            <pre className="mt-3 whitespace-pre-wrap rounded-md border border-stone-300 bg-[#FAF9F6] p-3.5 font-sans text-xs leading-relaxed text-[#1C1917]">
              {activeOffer.messageDraft}
            </pre>

            {showRejectBox && (
              <div className="mt-3 rounded-md border border-[#9F1239]/40 bg-[#FFF1F2] p-3">
                <label className="block text-xs font-semibold text-[#881337]">
                  Alasan penolakan (tersimpan ke log audit)
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Contoh: Harga terlalu rendah, tunda minggu depan"
                    className="mt-1.5 min-h-[44px] w-full rounded-md border border-[#9F1239]/40 bg-white px-3 py-2 text-xs text-[#1C1917]"
                  />
                </label>
                <div className="mt-2.5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowRejectBox(false)}
                    className="tap-target rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-[#292524]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmReject}
                    className="tap-target rounded-md bg-[#9F1239] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#881337]"
                  >
                    Konfirmasi Tolak
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Action bar for the active proposal */}
      <div className="flex flex-col gap-3 rounded-lg border border-stone-300 bg-white px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <p className="text-xs text-[#292524]">
          <span className="font-mono font-semibold">#{activeOffer.id}</span> siap diputuskan. Pendapatan bersih anggota:{' '}
          <span className="font-mono font-semibold text-[#14532D] tabular-nums">
            {formatRp(net)}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowRejectBox((p) => !p)
              setIsEditing(false)
            }}
            className="tap-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#9F1239]/50 bg-[#FFF1F2] px-3.5 py-2 text-xs font-semibold text-[#881337] hover:bg-[#FFE4E6] sm:flex-none"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Tolak
          </button>
          <button
            type="button"
            onClick={() => {
              setIsEditing((p) => !p)
              setShowRejectBox(false)
            }}
            className="tap-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-stone-400 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100 sm:flex-none"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Ubah Nilai
          </button>
          <button
            type="button"
            onClick={() => onApprove(activeOffer.id)}
            className="tap-target inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#164E30] px-4 py-2 text-xs font-semibold text-white hover:bg-[#14532D] sm:w-auto"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Setujui & Kirim
          </button>
        </div>
      </div>
    </div>
  )
}
