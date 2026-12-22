import { formatDateId } from '../lib/format'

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
                  Memuat data dari server…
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

export function BuyersView({ buyers }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {buyers.length === 0 && (
        <p className="rounded-lg border border-stone-300 bg-white px-5 py-10 text-center text-xs text-[#57534E]">
          Memuat data dari server…
        </p>
      )}
      {buyers.map((b) => (
        <article
          key={b.id}
          className="rounded-lg border border-stone-300 bg-white p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#1C1917]">{b.name}</h2>
              <p className="mt-0.5 text-xs text-[#57534E]">
                {b.type} ({b.city})
              </p>
            </div>
            <span className="rounded-sm border border-stone-300 bg-[#FAF9F6] px-2 py-0.5 font-mono text-[11px] font-medium text-[#292524]">
              {b.channel}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {b.commodities.map((c) => (
              <span
                key={c}
                className="rounded-sm border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs text-[#292524]"
              >
                {c}
              </span>
            ))}
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-stone-200 pt-3 text-xs">
            <div>
              <dt className="text-[#57534E]">Maks Order</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#1C1917]">
                {b.maxOrderKg} kg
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
                  b.avgPriceVsMarket.startsWith('-')
                    ? 'text-[#881337]'
                    : 'text-[#14532D]'
                }`}
              >
                {b.avgPriceVsMarket}
              </dd>
            </div>
          </dl>
        </article>
      ))}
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
