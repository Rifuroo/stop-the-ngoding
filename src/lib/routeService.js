const OSRM_DRIVING_URL = 'https://router.project-osrm.org/route/v1/driving'
const DEFAULT_TIMEOUT_MS = 8000

function isValidLatLng(point) {
  if (!Array.isArray(point) || point.length < 2) return false
  const [lat, lng] = point
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

function normalizeGeometry(coordinates) {
  if (!Array.isArray(coordinates)) return null
  const points = []
  for (const pair of coordinates) {
    if (!Array.isArray(pair) || pair.length < 2) return null
    const [lng, lat] = pair
    const point = [lat, lng]
    if (!isValidLatLng(point)) return null
    points.push(point)
  }
  return points.length >= 2 ? points : null
}

// OSRM wants lng,lat pairs and GeoJSON replies with the same order; Leaflet wants lat,lng.
// Any failure returns null so the map can quietly keep its straight fallback line.
export async function fetchRoadRoute(originLatLng, buyerLatLng, { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!isValidLatLng(originLatLng) || !isValidLatLng(buyerLatLng)) return null

  const [originLat, originLng] = originLatLng
  const [buyerLat, buyerLng] = buyerLatLng
  const url =
    `${OSRM_DRIVING_URL}/${originLng},${originLat};${buyerLng},${buyerLat}` +
    '?overview=full&geometries=geojson'

  const controller = new AbortController()
  const abortFromCaller = () => controller.abort()
  if (signal?.aborted) controller.abort()
  else signal?.addEventListener('abort', abortFromCaller, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) return null
    const payload = await response.json().catch(() => null)
    if (!payload || payload.code !== 'Ok') return null
    const route = payload.routes?.[0]
    return normalizeGeometry(route?.geometry?.coordinates)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abortFromCaller)
  }
}
