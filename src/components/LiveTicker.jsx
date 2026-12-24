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

export default function LiveTicker({ commodities }) {
  // PIHPS only reports trading days, so the window comes from the points we actually have.
  // Commodities can differ by a point or two; show the longest series instead of the first row's.
  const windowDays = Math.max(0, ...commodities.map((c) => c.sparkline?.length ?? 0))

  return (
    <div
      className="w-full border-b border-stone-300 bg-[#EFECE5] px-4 py-2"
      aria-label="Harga acuan komoditas pasar"
    >
      <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-6 whitespace-nowrap">
          {commodities.length === 0 && (
            <span className="text-xs text-[#57534E]">Belum ada harga acuan pasar.</span>
          )}
          {commodities.map((c) => {
            const positive = c.delta >= 0
            return (
              <div key={c.id} className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-[#1C1917]">{c.name}</span>
                <span className="font-mono font-medium text-[#292524] tabular-nums">
                  {formatRp(c.price)}/{c.unit}
                </span>
                <MiniSparkline points={c.sparkline} positive={positive} />
                <span
                  className={`rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                    positive
                      ? 'bg-[#DCFCE7] text-[#14532D]'
                      : 'bg-[#FFE4E6] text-[#881337]'
                  }`}
                >
                  {positive ? '+' : ''}
                  {c.delta.toFixed(1)}%
                </span>
              </div>
            )
          })}
        </div>
        {commodities.length > 0 && (
          <span className="hidden shrink-0 text-[11px] font-medium text-[#44403C] xl:inline">
            Harga nasional PIHPS
            {windowDays >= 2 && ` · perubahan ${windowDays} hari terakhir`}
          </span>
        )}
      </div>
    </div>
  )
}
