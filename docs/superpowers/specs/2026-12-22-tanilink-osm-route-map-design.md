# OSM Route Map Design

Date: 22 December 2026
Status: waiting for user approval

## Intent

Replace the static SVG route map with an OpenStreetMap map and real buyer locations from the backend.
The map keeps the existing Cabai Rawit allocation view and approval actions.

## Goals

- Show the cooperative warehouse and buyers on real map tiles from OpenStreetMap.
- Backend stores and returns real `latitude` and `longitude` for buyers and the cooperative origin.
- Draw simple straight route lines from the warehouse to each Cabai Rawit buyer.
- Keep empty, loading, and selected-route states usable.

## Non-goals

- No road-following routing (OSRM).
- No runtime geocoding through Nominatim.
- No Indonesian administrative boundary tables.
- No live shipment tracking.

## Approaches

### A. Leaflet + OSM tiles, coordinates stored in backend (chosen)

Backend owns the origin and buyer coordinates. Frontend renders Leaflet tiles, markers, and straight
polylines. Simple, fast, no external API key or runtime geocoding.

### B. Backend proxy for Nominatim/OSRM

Adds network latency, rate limits, and caching for no gain because the user only needs straight lines.

### C. Full administrative region table

Rejected: city and real coordinates are enough for this map.

## Implementation Shape

- Migration `0004_buyer_coordinates.sql`: replace `coords_x`/`coords_y` with `latitude`/`longitude` on `buyers`.
- Seed buyers with real city-center coordinates.
- Backend response shape: `coords: { lat, lng }`; buyer and offer endpoints both use it.
- Add `GET /api/regions` returning `{ origin: { name, city, latitude, longitude } }`.
- `RouteMapView` uses Leaflet + OSM tiles, circle markers for origin/buyers, straight lines, selected state,
  and fit bounds. Keep the existing summary panel and approval buttons.
- Update backend tests and typecheck; run frontend build.

## Constraints

- OSM tile usage keeps visible attribution.
- No API key.
- Empty database must still render the map or a clear empty state.
