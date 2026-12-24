import { useEffect, useRef, useState } from 'react'
import { formatRp } from '../lib/format'

function MiniSparkline({ points, positive }) {
  if (!points || points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const range = max - min || 1
  const width = 44
  const height = 16
  const coords = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * width
      const y = height - ((p - min) / range) * (height - 4) - 2
      return `${x},${y}`
    })
    .join(' ')

  return (
    <svg
      width={width}
      height={height}
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <polyline
        fill="none"
        stroke={positive ? '#166534' : '#9F1239'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  )
}

function DeltaPill({ delta }) {
  const positive = delta >= 0
  return (
    <span
      className={`rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
        positive ? 'bg-[#DCFCE7] text-[#14532D]' : 'bg-[#FFE4E6] text-[#881337]'
      }`}
    >
      {positive ? '+' : ''}
      {delta.toFixed(1)}%
    </span>
  )
}

export default function LiveTicker({ commodities }) {
  const [open, setOpen] = useState(false)
  const tickerRef = useRef(null)

  // PIHPS only reports trading days, so the window comes from the points we actually have.
  // Commodities can differ by a point or two; show the longest series instead of the first row's.
  const windowDays = Math.max(0, ...commodities.map((c) => c.sparkline?.length ?? 0))

  // The bar only has room for what the coop can actually trade: commodities with stockKg > 0.
  // When nothing is stocked, fall back to the first three rows so the bar is never empty.
  const stocked = commodities.filter((c) => (c.stockKg ?? 0) > 0)
  const highlights = stocked.length > 0 ? stocked : commodities.slice(0, 3)

  const isEmpty = commodities.length === 0
  const isOpen = open && !isEmpty

  // While the panel is open, close it on Escape or on any click outside the ticker.
  useEffect(() => {
    if (!isOpen) return

    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onMouseDown = (event) => {
      // The ticker wrapper holds both the bar and the panel, so a click on the
      // toggle itself is not treated as "outside" and keeps toggling.
      if (tickerRef.current && !tickerRef.current.contains(event.target)) setOpen(false)
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onMouseDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onMouseDown)
    }
  }, [isOpen])

  return (
    <div
      ref={tickerRef}
      className="w-full border-b border-stone-300 bg-[#EFECE5]"
      aria-label="Harga acuan komoditas pasar"
    >
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
        {isEmpty && (
          <span className="text-xs text-[#57534E]">Belum ada harga acuan pasar.</span>
        )}

        {highlights.map((c) => (
          <div key={c.id} className="flex items-center gap-2 whitespace-nowrap text-xs">
            <span className="font-semibold text-[#1C1917]">{c.name}</span>
            <span className="font-mono font-medium text-[#292524] tabular-nums">
              {formatRp(c.price)}/{c.unit}
            </span>
            <MiniSparkline points={c.sparkline} positive={c.delta >= 0} />
            <DeltaPill delta={c.delta} />
          </div>
        ))}

        {!isEmpty && (
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-[11px] font-medium text-[#44403C] sm:inline">
              Harga nasional PIHPS
              {windowDays >= 2 && ` · perubahan ${windowDays} hari terakhir`}
            </span>
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={isOpen}
              aria-controls="ticker-all-prices"
              className="shrink-0 cursor-pointer rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-[#292524] transition-colors hover:bg-[#FAF9F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#44403C]"
            >
              Lihat semua ({commodities.length})
            </button>
          </div>
        )}
      </div>

      {isOpen && (
        <div
          id="ticker-all-prices"
          role="region"
          aria-label="Semua harga acuan komoditas pasar"
          className="max-h-[60vh] w-full overflow-y-auto overflow-x-hidden border-t border-stone-300 bg-[#FAF9F6] shadow-lg"
        >
          <div className="mx-auto max-w-[1600px] px-4 py-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {commodities.map((c) => (
                <div
                  key={c.id}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-2"
                >
                  <p className="truncate text-xs font-semibold text-[#1C1917]">{c.name}</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium text-[#292524] tabular-nums">
                      {formatRp(c.price)}/{c.unit}
                    </span>
                    <MiniSparkline points={c.sparkline} positive={c.delta >= 0} />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <DeltaPill delta={c.delta} />
                    <span className="truncate text-[10px] font-medium text-[#57534E]">
                      {c.region}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
