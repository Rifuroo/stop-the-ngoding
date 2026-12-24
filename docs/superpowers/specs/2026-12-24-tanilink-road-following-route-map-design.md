# OSM Road-Following Route Map Design

Date: 22 December 2026
Status: waiting for user approval

## Intent

Replace straight lines on the Cabai Rawit route map with road-following paths so the map
reads like a delivery route, not a radar chart. Keep the existing OpenStreetMap map, markers,
summary panel, selection, and approval actions.

## Goals

- Draw each route from the cooperative warehouse to a buyer along public roads.
- Use the OSRM public demo server from the frontend; no API key, no backend change.
- Show the real road path when routing succeeds, and fall back to the current straight line
  when OSRM is slow, rate-limited, offline, or returns no route.
- Keep selected-route highlighting, tooltips, popups, fit bounds, resize handling, and
  polling redraw behavior intact.
- Show subtle route context in the map header if useful, without changing approval copy.

## Non-goals

- No backend routing proxy, cache table, or self-hosted OSRM.
- No live traffic, ETA promises, or turn-by-turn directions.
- No change to origin/buyer coordinates or offer serialization.
- No change to approval thresholds or agent flow.

## Approaches

### A. Frontend calls OSRM public demo API (chosen)

`RouteMapView` asks `router.project-osrm.org` for a driving route between origin and buyer,
with `overview=full&geometries=geojson`. The returned coordinates become the Leaflet polyline.
Public demo server is acceptable for this hackathon and needs no key. Frontend-only keeps the
backend unchanged; risk is an external dependency, handled by a straight-line fallback.

### B. Backend proxy/cache for OSRM

Would hide rate limits and let us cache, but adds a new endpoint, service, and failure surface
for no hackathon gain. Rejected.

### C. Precomputed GeoJSON routes

Stable at runtime, but every new buyer or origin change needs regeneration. Rejected for now.

## Implementation Shape

- Add a small routing helper in `src/lib/routeService.js` (or similar) with:
  - `fetchRoadRoute(originPoint, buyerPoint, signal)` calling OSRM's driving route endpoint.
  - `null` return on any error, timeout, non-OK response, malformed payload, or fewer than
    two points so callers fall back.
- In `RouteMapView`, keep a cache keyed by rounded origin+buyer coordinates while mounted.
  Draw straight line immediately, then replace with road geometry when routing resolves.
  If the user clicks a route during loading, do not lose selection; a late response must
  respect the current selected route's color/weight.
- Abort in-flight routing requests on unmount and when the route signature changes. Keep
  successful cached paths across polling redraws so the map does not flicker.
- Add an OSRM request timeout (short, e.g. 6-8s) and use `AbortController`; network/parse
  failures are silent, not toast-worthy.
- Keep OSM attribution visible. Optionally note `OSRM` in the map header only if it reads
  naturally; do not add heavy UI.
- No backend migration, endpoint, or serialization change.

## Constraints

- OSRM endpoint: `https://router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}?overview=full&geometries=geojson`.
- OSRM GeoJSON coordinates are `[lng, lat]`; Leaflet needs `[lat, lng]`.
- Existing empty state, invalid-coordinate skipping, `ResizeObserver`, popup/tooltip DOM
  safety, and reduced redraws during polling must remain.
- Empty database must still render the map or a clear empty state.
- The public OSRM service is best-effort; the map must still work offline.

## Verification

- `npm run build` passes.
- With pending offers `TL-207` and `TL-208`, both routes draw along roads on the Bogor–Jakarta
  corridor; selecting a route highlights only that road path and its marker.
- Blocking `router.project-osrm.org` (devtools/offline) leaves straight lines and all
  existing map interactions working.
- No console errors on unmount/reload and no repeated OSRM calls for unchanged routes during
  5-second offer polling.
