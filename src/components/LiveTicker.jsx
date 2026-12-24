import { useEffect, useMemo, useRef, useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { formatRp } from '../lib/format'

const PIN_STORAGE_KEY = 'tanilink.pinnedCommodities'
const MAX_PINNED = 3
const DEFAULT_PINNED_ID = 'cabai_rawit_merah'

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

// Storage can throw (private mode, blocked cookies) and can hold anything the
// user or a previous build left behind, so every read is defensive.
function readStoredPins() {
  try {
    const raw = window.localStorage.getItem(PIN_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const ids = parsed.filter((id) => typeof id === 'string' && id.length > 0)
    return ids.length > 0 ? Array.from(new Set(ids)) : null
  } catch {
    return null
  }
}

function writeStoredPins(ids) {
  try {
    window.localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // Nothing to do: pins still live in memory for this session.
  }
}

// The coop's headline commodity goes first, the rest is filled with the first
// rows the API returned so the bar is never empty.
function buildDefaultPins(commodities) {
  const ids = []
  if (commodities.some((c) => c.id === DEFAULT_PINNED_ID)) ids.push(DEFAULT_PINNED_ID)
  for (const c of commodities) {
    if (ids.length >= MAX_PINNED) break
    if (!ids.includes(c.id)) ids.push(c.id)
  }
  return ids.slice(0, MAX_PINNED)
}

export default function LiveTicker({ commodities }) {
  const [open, setOpen] = useState(false)
  // null = the user has not chosen pins yet, so the default set applies.
  const [pinnedIds, setPinnedIds] = useState(null)
  const [pinNotice, setPinNotice] = useState(false)
  const tickerRef = useRef(null)

  const isEmpty = commodities.length === 0

  // PIHPS only reports trading days, so the window comes from the points we actually have.
  // Commodities can differ by a point or two; show the longest series instead of the first row's.
  const windowDays = Math.max(0, ...commodities.map((c) => c.sparkline?.length ?? 0))

  // Restore pins once on mount. Commodities arrive async, so ids are validated
  // against the catalogue in the render below instead of here.
  useEffect(() => {
    const stored = readStoredPins()
    if (stored) setPinnedIds(stored)
  }, [])

  // Drop pins whose commodity disappeared from the feed, keep the pin order.
  const validPinnedIds = useMemo(() => {
    if (!pinnedIds) return null
    const known = new Set(commodities.map((c) => c.id))
    return pinnedIds.filter((id) => known.has(id))
  }, [commodities, pinnedIds])

  const highlightIds = useMemo(() => {
    if (validPinnedIds) return validPinnedIds.slice(0, MAX_PINNED)
    return buildDefaultPins(commodities)
  }, [commodities, validPinnedIds])

  const highlights = useMemo(() => {
    const byId = new Map(commodities.map((c) => [c.id, c]))
    return highlightIds.map((id) => byId.get(id)).filter(Boolean)
  }, [commodities, highlightIds])

  // Persist only real user choices: writing the default set (or an empty array
  // while the feed is still loading) would wipe pins saved in a past session.
  const applyPins = (nextIds) => {
    const next = nextIds.slice(0, MAX_PINNED)
    setPinnedIds(next)
    writeStoredPins(next)
    setPinNotice(false)
  }

  const togglePin = (id) => {
    const current = highlightIds
    if (current.includes(id)) {
      applyPins(current.filter((pinned) => pinned !== id))
      return
    }
    if (current.length >= MAX_PINNED) {
      setPinNotice(true)
      return
    }
    applyPins([...current, id])
  }

  const isOpen = open && !isEmpty
  const pinnedCount = highlightIds.length
  const atPinLimit = pinnedCount >= MAX_PINNED

  // While the panel is open, close it on Escape or on any click outside the ticker.
  useEffect(() => {
    if (!isOpen) return

    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onMouseDown = (event) => {
      // The ticker wrapper holds both the bar and the floating panel, so a click
      // inside the panel or on the toggle is not treated as "outside".
      if (tickerRef.current && !tickerRef.current.contains(event.target)) setOpen(false)
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onMouseDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onMouseDown)
    }
  }, [isOpen])

  // The "max pinned" note should not linger after the panel is closed.
  useEffect(() => {
    if (!isOpen) setPinNotice(false)
  }, [isOpen])

  return (
    <div
      ref={tickerRef}
      className="relative w-full border-b border-stone-300 bg-[#EFECE5]"
      aria-label="Harga acuan komoditas pasar"
    >
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 sm:gap-x-4 sm:gap-y-1 sm:px-4">
        {isEmpty && (
          <span className="text-xs text-[#57534E]">Belum ada harga acuan pasar.</span>
        )}

        {!isEmpty && (
          <div className="order-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 sm:gap-x-4 sm:gap-y-1">
            {highlights.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-1.5 whitespace-nowrap text-[11px] sm:gap-2 sm:text-xs"
              >
                <span className="font-semibold text-[#1C1917]">{c.name}</span>
                <span className="font-mono font-medium text-[#292524] tabular-nums">
                  {formatRp(c.price)}/{c.unit}
                </span>
                <span className="hidden sm:inline-flex">
                  <MiniSparkline points={c.sparkline} positive={c.delta >= 0} />
                </span>
                <DeltaPill delta={c.delta} />
              </div>
            ))}
          </div>
        )}

        {/* On mobile the toggle is ordered first (flex order, not DOM order) so it
            always sits on the first row at the right, with the pinned items
            wrapping underneath it instead of pushing it to the bottom. */}
        {!isEmpty && (
          <div className="order-1 ml-auto flex items-center gap-3 sm:order-2">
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
          className="absolute right-4 top-full z-40 mt-1 max-h-[60vh] w-[min(920px,calc(100vw-2rem))] overflow-y-auto overflow-x-hidden rounded-md border border-stone-300 bg-[#FAF9F6] shadow-lg"
        >
          <div className="px-3 py-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-[11px] font-semibold text-[#1C1917]">
                Semua harga acuan · {commodities.length} komoditas
              </p>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-[#57534E]">
                  {pinnedCount}/{MAX_PINNED} di pin
                </span>
                <span
                  role="status"
                  aria-live="polite"
                  className={`text-[11px] font-semibold text-[#9F1239] ${
                    pinNotice ? '' : 'sr-only'
                  }`}
                >
                  {pinNotice ? `Maksimal ${MAX_PINNED} chart di pin` : ''}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {commodities.map((c) => {
                const pinned = highlightIds.includes(c.id)
                const blocked = !pinned && atPinLimit
                return (
                  <div
                    key={c.id}
                    className={`min-w-0 rounded-md border px-2.5 py-2 ${
                      pinned
                        ? 'border-[#164E30] bg-[#F1F7F2]'
                        : 'border-stone-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-xs font-semibold text-[#1C1917]">
                        {c.name}
                      </p>
                      <button
                        type="button"
                        onClick={() => togglePin(c.id)}
                        aria-pressed={pinned}
                        aria-label={pinned ? `Lepas pin ${c.name}` : `Pin ${c.name}`}
                        title={
                          blocked
                            ? `Maksimal ${MAX_PINNED} chart di pin`
                            : pinned
                              ? `Lepas pin ${c.name}`
                              : `Pin ${c.name}`
                        }
                        className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#44403C] ${
                          pinned
                            ? 'border-[#164E30] bg-[#164E30] text-white hover:bg-[#12402a]'
                            : blocked
                              ? 'border-stone-300 bg-stone-100 text-[#57534E] hover:bg-stone-200'
                              : 'border-stone-300 bg-white text-[#292524] hover:bg-[#FAF9F6]'
                        }`}
                      >
                        {pinned ? (
                          <PinOff className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Pin className="h-3 w-3" aria-hidden="true" />
                        )}
                        {pinned ? 'Lepas' : 'Pin'}
                      </button>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="min-w-0 font-mono text-xs font-medium text-[#292524] tabular-nums">
                        {formatRp(c.price)}/{c.unit}
                      </span>
                      <MiniSparkline points={c.sparkline} positive={c.delta >= 0} />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <DeltaPill delta={c.delta} />
                      <span className="min-w-0 truncate text-[10px] font-medium text-[#57534E]">
                        {c.region}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
