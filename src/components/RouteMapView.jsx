import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { CheckCircle2, MapPin, Send, Navigation } from 'lucide-react'
import { formatRp } from '../lib/format'
import { fetchRoadRoute } from '../lib/routeService.js'

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const DEFAULT_CENTER = [-2.5, 118]
const DEFAULT_ZOOM = 5
const ROUTE_COLOR = '#164E30'
const ROUTE_MUTED = '#4B7A60'

function validPoint(coords) {
  if (!coords || coords.lat == null || coords.lng == null) return null
  if (coords.lat === '' || coords.lng === '') return null
  const lat = Number(coords.lat)
  const lng = Number(coords.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return [lat, lng]
}

function originPoint(origin) {
  if (!origin) return null
  return validPoint({ lat: origin.latitude, lng: origin.longitude })
}

function routeCacheKey(originLatLng, point) {
  return `${originLatLng[0].toFixed(5)},${originLatLng[1].toFixed(5)}|${point[0].toFixed(5)},${point[1].toFixed(5)}`
}

function createTextElement(tag, text) {
  const element = document.createElement(tag)
  element.textContent = text
  return element
}

function createTooltipElement(text) {
  return createTextElement('div', text)
}

function createPopupElement(title, lines) {
  const container = document.createElement('div')
  container.append(createTextElement('strong', title))
  for (const line of lines) {
    container.append(createTextElement('div', line))
  }
  return container
}

export default function RouteMapView({ offers, origin, onApproveAllCabai, onGoToApproval }) {
  const activeRoutes = useMemo(
    () => offers.filter((o) => o.commodity === 'Cabai Rawit Merah'),
    [offers],
  )
  const [selectedId, setSelectedId] = useState(activeRoutes[0]?.id || null)
  const mapContainerRef = useRef(null)
  const mapRef = useRef(null)
  const routeLayerRef = useRef(null)
  const fitKeyRef = useRef(null)
  // Road geometry survives offer polling; a null entry marks a failed lookup so it is not retried until unmount.
  const routePathsRef = useRef(new Map())
  const routeRequestsRef = useRef(new Map())
  const [roadPathVersion, setRoadPathVersion] = useState(0)
  const [pendingRouteCount, setPendingRouteCount] = useState(0)
  const hasRoadPaths = useMemo(
    () => [...routePathsRef.current.values()].some(Boolean),
    [roadPathVersion],
  )

  useEffect(() => {
    if (activeRoutes.length === 0) {
      if (selectedId !== null) setSelectedId(null)
      return
    }
    if (!activeRoutes.some((route) => route.id === selectedId)) {
      setSelectedId(activeRoutes[0].id)
    }
  }, [activeRoutes, selectedId])

  const totalVolume = activeRoutes.reduce((s, r) => s + r.volumeKg, 0)
  const totalContract = activeRoutes.reduce((s, r) => s + r.offerPrice * r.volumeKg, 0)
  const totalLogistics = activeRoutes.reduce((s, r) => s + r.logisticsCost, 0)
  const totalNet = totalContract - totalLogistics
  const hasRoutes = activeRoutes.length > 0
  const allApproved = hasRoutes && activeRoutes.every((r) => r.status === 'sent')
  // Polling returns fresh arrays every few seconds. Redraw only when map data actually changes,
  // so an open popup or hover does not reset on each refresh.
  const routeSignature = useMemo(
    () =>
      JSON.stringify({
        origin: origin
          ? [origin.name, origin.city, origin.latitude, origin.longitude]
          : null,
        routes: activeRoutes.map((route) => [
          route.id,
          route.buyer,
          route.city,
          route.volumeKg,
          route.offerPrice,
          route.coords?.lat,
          route.coords?.lng,
        ]),
        totalVolume,
      }),
    [activeRoutes, origin, totalVolume],
  )

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container) return undefined

    const map = L.map(container, { zoomControl: true, attributionControl: true }).setView(
      DEFAULT_CENTER,
      DEFAULT_ZOOM,
    )
    L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
    }).addTo(map)
    routeLayerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    const resizeObserver = new ResizeObserver(() => map.invalidateSize())
    resizeObserver.observe(container)
    const frame = window.requestAnimationFrame(() => map.invalidateSize())

    return () => {
      window.cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      for (const request of routeRequestsRef.current.values()) request.abort()
      routeRequestsRef.current.clear()
      routePathsRef.current.clear()
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
      fitKeyRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = routeLayerRef.current
    if (!map || !layer) return

    layer.clearLayers()

    const originLatLng = originPoint(origin)
    const mappedRoutes = activeRoutes
      .map((route) => ({ route, point: validPoint(route.coords) }))
      .filter(({ point }) => point !== null)

    if (originLatLng) {
      const marker = L.circleMarker(originLatLng, {
        radius: 9,
        color: '#FFFFFF',
        weight: 3,
        fillColor: ROUTE_COLOR,
        fillOpacity: 1,
      }).addTo(layer)
      marker.bindTooltip(createTooltipElement(`${origin.name} (${totalVolume} kg)`), {
        direction: 'top',
        offset: [0, -8],
      })
      marker.bindPopup(
        createPopupElement(origin.name, [origin.city, `Total alokasi ${totalVolume} kg`]),
      )
    }

    for (const { route, point } of mappedRoutes) {
      const isSelected = selectedId === route.id
      if (originLatLng) {
        const key = routeCacheKey(originLatLng, point)
        const roadPath = routePathsRef.current.get(key)
        // Only draw the real road geometry. A straight placeholder line lingered whenever OSRM
        // was slow or failed, so the route line appears once the lookup resolves.
        if (roadPath) {
          const line = L.polyline(roadPath, {
            color: isSelected ? ROUTE_COLOR : ROUTE_MUTED,
            weight: isSelected ? 4 : 2.5,
            opacity: 0.9,
            dashArray: isSelected ? null : '6 5',
          }).addTo(layer)
          line.on('click', () => setSelectedId(route.id))
          line.bindTooltip(createTooltipElement(`${route.buyer} · ${route.volumeKg} kg`), {
            sticky: true,
          })
        }

        if (!routePathsRef.current.has(key) && !routeRequestsRef.current.has(key)) {
          const request = new AbortController()
          routeRequestsRef.current.set(key, request)
          setPendingRouteCount(routeRequestsRef.current.size)
          void fetchRoadRoute(originLatLng, point, { signal: request.signal }).then((path) => {
            // The map effect cleanup clears this map on unmount, so a stale response is dropped here.
            if (routeRequestsRef.current.get(key) !== request || !mapRef.current) return
            routeRequestsRef.current.delete(key)
            setPendingRouteCount(routeRequestsRef.current.size)
            // Remember failures too, so polling does not hammer OSRM for an unreachable pair.
            routePathsRef.current.set(key, path)
            setRoadPathVersion((v) => v + 1)
          })
        }
      }

      const marker = L.circleMarker(point, {
        radius: isSelected ? 8 : 6,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: isSelected ? ROUTE_COLOR : '#2E6A4A',
        fillOpacity: 1,
      }).addTo(layer)
      marker.on('click', () => setSelectedId(route.id))
      marker.bindTooltip(createTooltipElement(route.buyer), {
        direction: 'top',
        offset: [0, -8],
      })
      marker.bindPopup(
        createPopupElement(route.buyer, [
          route.city,
          `${route.volumeKg} kg · ${formatRp(route.offerPrice)}/kg`,
        ]),
      )
    }

    const points = [
      ...(originLatLng ? [originLatLng] : []),
      ...mappedRoutes.map(({ point }) => point),
    ]
    const fitKey = [
      originLatLng ? `${originLatLng[0]},${originLatLng[1]}` : '',
      ...mappedRoutes.map(({ route, point }) => `${route.id}:${point[0]},${point[1]}`),
    ].join('|')

    if (points.length > 0 && fitKey !== fitKeyRef.current) {
      fitKeyRef.current = fitKey
      if (points.length === 1) {
        map.setView(points[0], 12)
      } else {
        map.fitBounds(L.latLngBounds(points), { padding: [32, 32], maxZoom: 12 })
      }
    }
  }, [routeSignature, selectedId, roadPathVersion])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="overflow-hidden rounded-lg border border-stone-300 bg-[#EDEBE4] xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-300 bg-white px-4 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1C1917]">
              <Navigation className="h-3.5 w-3.5 text-[#164E30]" aria-hidden="true" />
              Alokasi Rute Cabai Rawit Merah ({totalVolume} kg)
            </span>
            <span className="text-[#44403C]">
              Peta OpenStreetMap
              {hasRoadPaths ? ' · jalur OSRM' : pendingRouteCount > 0 ? ' · memuat jalur…' : ''}
              {origin ? ` · ${origin.city}` : ''}
            </span>
          </div>

          <div className="relative">
            <div
              ref={mapContainerRef}
              role="region"
              aria-label="Peta rute pengiriman Cabai Rawit Merah dari Gudang Koperasi di Bogor ke pembeli"
              className="relative z-0 h-[300px] w-full sm:h-[380px] lg:h-[430px]"
            />
            {!hasRoutes && (
              <div className="pointer-events-none absolute inset-x-4 top-4 z-[500] rounded-md border border-stone-300 bg-white/95 px-3 py-2 text-center text-xs text-[#44403C] shadow-sm">
                Belum ada rute Cabai Rawit Merah. Jalankan agen untuk membuat draf penawaran.
              </div>
            )}
          </div>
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
                  !hasRoutes
                    ? 'bg-stone-200 text-[#292524]'
                    : allApproved
                      ? 'bg-[#DCFCE7] text-[#14532D]'
                      : 'bg-[#FEF3C7] text-[#78350F]'
                }`}
              >
                {!hasRoutes ? 'Belum Ada Rute' : allApproved ? 'Terkirim' : 'Menunggu Izin'}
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
                  'get_market_price("cabai_rawit_merah")',
                  'check_farmer_stock("cabai_rawit_merah")',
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
              disabled={!hasRoutes || allApproved}
              className="tap-target flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#164E30] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#14532D] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {!hasRoutes ? 'Belum Ada Rute' : allApproved ? 'Semua Terkirim' : 'Setujui Semua Rute'}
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
