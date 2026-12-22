import { useState } from 'react'
import { CheckCircle2, MapPin, Send, Navigation } from 'lucide-react'
import { formatRp } from '../lib/format'

const COOPERATIVE_ORIGIN = {
  name: 'Gudang Koperasi (Bogor)',
  city: 'Bogor',
  coords: { x: 380, y: 365 },
}

export default function RouteMapView({ offers, onApproveAllCabai, onGoToApproval }) {
  const activeRoutes = offers.filter((o) => o.commodity === 'Cabai Rawit')
  const [selectedId, setSelectedId] = useState(activeRoutes[0]?.id || null)

  const totalVolume = activeRoutes.reduce((s, r) => s + r.volumeKg, 0)
  const totalContract = activeRoutes.reduce((s, r) => s + r.offerPrice * r.volumeKg, 0)
  const totalLogistics = activeRoutes.reduce((s, r) => s + r.logisticsCost, 0)
  const totalNet = totalContract - totalLogistics
  const allApproved = activeRoutes.length > 0 && activeRoutes.every((r) => r.status === 'sent')

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Stylized SVG route map: renders client-side with zero backend API cost */}
        <div className="overflow-hidden rounded-lg border border-stone-300 bg-[#EDEBE4] xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-300 bg-white px-4 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1C1917]">
              <Navigation className="h-3.5 w-3.5 text-[#164E30]" aria-hidden="true" />
              Alokasi Rute Cabai Rawit ({totalVolume} kg)
            </span>
            <span className="text-[#44403C]">
              Peta SVG lokal (tanpa API eksternal)
            </span>
          </div>

          <svg
            viewBox="0 0 800 460"
            role="img"
            aria-label="Peta skema rute pengiriman Cabai Rawit dari Gudang Koperasi di Bogor ke Jakarta Selatan dan Jakarta Timur"
            className="block h-[300px] w-full sm:h-[380px] lg:h-[430px]"
          >
            <rect width="800" height="460" fill="#EDEBE4" />
            <ellipse cx="445" cy="275" rx="95" ry="42" fill="#D9E6DC" />
            <ellipse cx="220" cy="300" rx="68" ry="38" fill="#D9E6DC" />
            <ellipse cx="620" cy="220" rx="75" ry="46" fill="#D9E6DC" />

            <path d="M120,420 Q290,340 380,365 T610,160 T760,40" fill="none" stroke="#FFFFFF" strokeWidth="5" />
            <path d="M380,365 Q360,260 265,125" fill="none" stroke="#FFFFFF" strokeWidth="4" />
            <path d="M380,365 Q430,240 500,112" fill="none" stroke="#FFFFFF" strokeWidth="4" />
            <path d="M150,175 Q360,150 640,145" fill="none" stroke="#FFFFFF" strokeWidth="3.5" />

            <path d="M405,460 C410,360 355,270 415,180 C455,120 430,50 465,0" fill="none" stroke="#C7DCE8" strokeWidth="10" strokeLinecap="round" />

            <text x="275" y="75" fill="#44403C" fontSize="13" fontWeight="600">Jakarta Selatan</text>
            <text x="515" y="78" fill="#44403C" fontSize="13" fontWeight="600">Jakarta Timur</text>
            <text x="392" y="220" fill="#57534E" fontSize="12" fontWeight="600">Depok</text>
            <text x="364" y="412" fill="#44403C" fontSize="13" fontWeight="600">Bogor</text>

            {activeRoutes.map((route, idx) => {
              const origin = COOPERATIVE_ORIGIN.coords
              const dest = route.coords
              const midX = idx === 0 ? (origin.x + dest.x) / 2 - 58 : (origin.x + dest.x) / 2 + 52
              const midY = (origin.y + dest.y) / 2 - 12
              const pathD = `M ${origin.x} ${origin.y} Q ${midX} ${midY} ${dest.x} ${dest.y}`
              const isSelected = selectedId === route.id
              const shortBuyer = route.buyer.replace(' (Simulasi)', '')

              return (
                <g
                  key={route.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Pilih rute ${shortBuyer}, ${route.volumeKg} kg`}
                  className="cursor-pointer"
                  onClick={() => setSelectedId(route.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedId(route.id)
                    }
                  }}
                >
                  <path
                    d={pathD}
                    fill="none"
                    stroke={isSelected ? '#164E30' : '#4B7A60'}
                    strokeWidth={isSelected ? '3.25' : '2'}
                    className="route-line"
                  />

                  <g transform={`translate(${midX - 58}, ${midY - 12})`}>
                    <rect
                      width="116"
                      height="24"
                      rx="4"
                      fill={isSelected ? '#164E30' : '#FFFFFF'}
                      stroke="#164E30"
                      strokeWidth="1.2"
                    />
                    <text
                      x="58"
                      y="16"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill={isSelected ? '#FFFFFF' : '#1C1917'}
                    >
                      {route.volumeKg} kg / {Math.round(route.offerPrice / 1000)}rb
                    </text>
                  </g>

                  <circle cx={dest.x} cy={dest.y} r="7" fill={isSelected ? '#164E30' : '#2E6A4A'} stroke="#FFFFFF" strokeWidth="2.5" />

                  <g transform={`translate(${dest.x - 82}, ${dest.y - 44})`}>
                    <rect
                      width="164"
                      height="28"
                      rx="4"
                      fill="#FFFFFF"
                      stroke={isSelected ? '#164E30' : '#78716C'}
                      strokeWidth={isSelected ? '1.8' : '1.1'}
                    />
                    <text x="82" y="18" textAnchor="middle" fontSize="11" fontWeight="600" fill="#1C1917">
                      {shortBuyer.length > 22 ? shortBuyer.slice(0, 22) + '...' : shortBuyer}
                    </text>
                  </g>
                </g>
              )
            })}

            <g>
              <circle cx={COOPERATIVE_ORIGIN.coords.x} cy={COOPERATIVE_ORIGIN.coords.y} r="10" fill="#164E30" stroke="#FFFFFF" strokeWidth="3" />
              <g transform={`translate(${COOPERATIVE_ORIGIN.coords.x - 98}, ${COOPERATIVE_ORIGIN.coords.y - 44})`}>
                <rect width="196" height="28" rx="4" fill="#1C1917" />
                <text x="98" y="18" textAnchor="middle" fontSize="11" fontWeight="600" fill="#FFFFFF">
                  {COOPERATIVE_ORIGIN.name} ({totalVolume} kg)
                </text>
              </g>
            </g>
          </svg>
        </div>

        {/* Side summary panel instead of overlapping floating glass cards */}
        <aside className="flex flex-col justify-between gap-4 rounded-lg border border-stone-300 bg-white p-4 xl:col-span-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1C1917]">
                Ringkasan {activeRoutes.length} Rute
              </h2>
              <span
                className={`rounded-sm px-2 py-0.5 text-xs font-semibold ${
                  allApproved
                    ? 'bg-[#DCFCE7] text-[#14532D]'
                    : 'bg-[#FEF3C7] text-[#78350F]'
                }`}
              >
                {allApproved ? 'Terkirim' : 'Menunggu Izin'}
              </span>
            </div>

            <div className="space-y-2">
              {activeRoutes.map((route) => {
                const isSelected = selectedId === route.id
                return (
                  <button
                    key={route.id}
                    type="button"
                    onClick={() => setSelectedId(route.id)}
                    aria-pressed={isSelected}
                    className={`tap-target w-full rounded-md border p-3 text-left text-xs transition ${
                      isSelected
                        ? 'border-[#164E30] bg-[#ECFDF5]'
                        : 'border-stone-300 bg-[#FAF9F6] hover:bg-stone-100'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-[#1C1917]">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#164E30]" aria-hidden="true" />
                      <span>{route.buyer}</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-xs text-[#292524]">
                      <span>{route.volumeKg} kg</span>
                      <span>{formatRp(route.offerPrice)}/kg</span>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="rounded-md border border-stone-200 bg-[#FAF9F6] p-3 text-xs">
              <p className="font-semibold text-[#1C1917]">Alur pembagian adaptif</p>
              <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-[#292524]">
                {[
                  'get_market_price("cabai_rawit")',
                  'check_farmer_stock("cabai_rawit")',
                  'query_buyers(300, "Jabodetabek")',
                ].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#166534]" aria-hidden="true" />
                    <span className="break-all">{t}</span>
                  </li>
                ))}
              </ul>
            </div>

            <dl className="space-y-1.5 border-t border-stone-200 pt-3 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#44403C]">Total kontrak bruto</dt>
                <dd className="font-mono font-semibold text-[#1C1917] tabular-nums">
                  {formatRp(totalContract)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#44403C]">Estimasi ongkir</dt>
                <dd className="font-mono text-[#881337] tabular-nums">
                  -{formatRp(totalLogistics)}
                </dd>
              </div>
              <div className="flex justify-between pt-1">
                <dt className="font-semibold text-[#14532D]">Net anggota</dt>
                <dd className="font-mono font-semibold text-[#14532D] tabular-nums">
                  {formatRp(totalNet)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={onApproveAllCabai}
              disabled={allApproved}
              className="tap-target flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#164E30] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#14532D] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {allApproved ? 'Semua Terkirim' : 'Setujui Semua Rute'}
            </button>
            <button
              type="button"
              onClick={onGoToApproval}
              className="tap-target rounded-md border border-stone-400 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
            >
              Tinjau
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}
