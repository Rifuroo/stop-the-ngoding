# OSM Route Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the fake SVG route map with an OpenStreetMap Leaflet map using real buyer/origin coordinates from the backend.

**Architecture:** Backend stores `latitude`/`longitude` on buyers, serves `coords: { lat, lng }` in buyer/offer payloads, and exposes the cooperative origin through `GET /api/regions`. Frontend renders Leaflet OSM tiles, circle markers, and straight route lines.

**Tech Stack:** Fastify, PostgreSQL/Supabase, Zod, React 19, Vite, Leaflet, OpenStreetMap tiles.

**Spec:** `docs/superpowers/specs/2026-12-22-tanilink-osm-route-map-design.md`

## Global Constraints

- No API key; use standard OSM tile URL with visible attribution.
- No OSRM, Nominatim runtime calls, or administrative boundary tables.
- Keep existing Cabai Rawit filtering, summary panel, selection, and approval buttons.
- Empty database must still render cleanly.

## Review Focus

- Buyer rows with missing coordinates should not crash map rendering.
- Offers arriving after initial mount must still appear and fit bounds.
- Repeated polling must not leak Leaflet map instances or listeners.
- Selected route highlight must stay in sync between map polylines and side buttons.
- Empty or non-Cabai offers must show the existing empty state, not a broken map.

---

### Task 1: Backend coordinates and regions endpoint

**Files:**
- Create: `backend/supabase/migrations/0004_buyer_coordinates.sql`
- Create: `backend/src/services/regions.ts`
- Create: `backend/src/routes/regions.ts`
- Modify: `backend/supabase/seed.sql`
- Modify: `backend/scripts/migrate.sh`
- Modify: `backend/test/helpers.ts`
- Modify: `backend/src/services/directory.ts`
- Modify: `backend/src/services/offerQueries.ts`
- Modify: `backend/src/lib/serializeOffer.ts`
- Modify: `backend/src/server.ts`
- Modify: `backend/test/api/readRoutes.test.ts`
- Modify: `backend/test/unit/serializeOffer.test.ts`

**Interfaces:**
- `BuyerResponse.coords` and `OfferResponse.coords`: `{ lat: number; lng: number } | null`
- `GET /api/regions` -> `{ origin: { name: string; city: string; latitude: number; longitude: number } }`
- `COOPERATIVE_ORIGIN = { name: 'Gudang Koperasi (Bogor)', city: 'Bogor', latitude: -6.5971, longitude: 106.806 }`

**Steps:**
- [x] Add migration replacing `coords_x`/`coords_y` with `latitude`/`longitude`; backfill by city for legacy rows, then set `not null`.
- [x] Set seed coordinates: B-01 `-6.2615, 106.8106`; B-02 `-6.2760, 106.8720`; B-03 `-6.5950, 106.8166`; B-04 `-6.4025, 106.7942`; B-05 `-6.1683, 106.7588`.
- [x] Add `0004_buyer_coordinates.sql` to `migrate.sh` and `test/helpers.ts` file lists before `seed.sql`.
- [x] Update directory/offer queries and serializers to emit `{ lat, lng }`.
- [x] Add `regions` service and route; register in `server.ts`.
- [x] Update failing tests: `readRoutes.test.ts` expects TL-204 coords `{ lat: -6.2615, lng: 106.8106 }` and `GET /api/regions` origin; `serializeOffer.test.ts` fixture/expectation uses `latitude`/`longitude`.
- [x] Run `node --test --env-file=.env test/api/readRoutes.test.ts test/unit/serializeOffer.test.ts`; expect all pass.
- [x] Run `npm run typecheck`; expect pass.

### Task 2: Leaflet OSM frontend map

**Files:**
- Modify: `package.json`, `package-lock.json` via `npm install leaflet`
- Modify: `src/lib/api.js`
- Modify: `src/App.jsx`
- Modify: `src/components/RouteMapView.jsx`

**Interfaces:**
- `fetchRegions = () => apiGet('/regions')`
- `RouteMapView` props: `{ offers, origin, onApproveAllCabai, onGoToApproval }`
- Origin object: `{ name, city, latitude, longitude }`

**Steps:**
- [x] Install `leaflet`, import `leaflet/dist/leaflet.css`.
- [x] Add `fetchRegions` and App state; fetch with directory refresh; pass `origin` to `RouteMapView`.
- [x] Rewrite `RouteMapView` SVG as Leaflet map: init once on mount, OSM tile layer with attribution, layer group for routes, circle markers for origin/buyers, straight polylines, tooltips/popups, fit bounds, selection click, cleanup on unmount.
- [x] Skip offers/buyers without valid numeric `coords`; preserve empty state when no Cabai Rawit routes.
- [x] Run `npm run build`; expect success.
- [x] Run `npm run typecheck` in `backend`; expect success.

### Task 3: Apply migration and verify live

**Files:**
- Apply: `backend/supabase/migrations/0004_buyer_coordinates.sql`
- Modify: `backend/README.md` / `README.md` only if coordinate contract notes need updating.

**Steps:**
- [x] Apply `0004` to `$SUPABASE_DB_URL` with `psql -v ON_ERROR_STOP=1 -f ...`.
- [x] Verify `/api/regions`, `/api/buyers`, `/api/offers` return new shape on port 3001; empty DB returns `[]` or origin only.
- [x] Run targeted backend tests plus `npm run build`.
