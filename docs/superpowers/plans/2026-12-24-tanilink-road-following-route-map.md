# Road-Following Route Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw Cabai Rawit routes in `RouteMapView` along public-road geometry from OSRM, with straight-line fallback.

**Architecture:** The frontend calls OSRM's public driving route endpoint for each origin-to-buyer pair, converts `[lng, lat]` GeoJSON coordinates to Leaflet `[lat, lng]`, caches results while the map is mounted, and redraws the existing route layer when geometry arrives. No backend change.

**Tech Stack:** React 19, Leaflet 1.9, browser `fetch` + `AbortController`, OSRM public demo API.

**Spec:** `docs/superpowers/specs/2026-12-24-tanilink-road-following-route-map-design.md`

## Global Constraints

- OSRM endpoint: `https://router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}?overview=full&geometries=geojson`.
- OSRM GeoJSON coordinates are `[lng, lat]`; Leaflet needs `[lat, lng]`.
- No API key, no backend routing proxy, no cache table.
- Routing failures must silently fall back to the existing straight line.
- Existing OSM tiles/attribution, markers, popups, tooltips, selection, fit bounds, `ResizeObserver`, invalid-coordinate skipping, and reduced redraws during polling must remain.
- Empty database must still render the map or a clear empty state.

## Review Focus

- `origin` or buyer coordinate is invalid: skip routing and keep the map usable.
- OSRM returns `code !== "Ok"`, no routes, malformed coordinates, or a 0/1-point geometry: fall back to straight line.
- OSRM is blocked, hangs, or returns non-2xx: fall back without console noise or unhandled rejection.
- Selected route changes while routing is still in flight: late responses must not paint the old selection style.
- Polling refreshes offers every 5 seconds: unchanged routes must not re-request OSRM or flicker.
- Component unmounts/reloads while fetch is pending: abort requests and clean up the map.

---

### Task 1: Add an OSRM route helper with tests

**Files:**
- Create: `src/lib/routeService.js`
- Create: `src/lib/routeService.test.js` (if test runner is available; otherwise verify via a small node script and keep helper pure)
- Modify: `package.json` only if adding a test script is needed

**Interfaces:**
- Consumes: Leaflet-style points `[lat, lng]`
- Produces: `fetchRoadRoute(originLatLng, buyerLatLng, { signal, timeoutMs } = {}) -> Promise<[lat, lng][] | null>`

- [ ] **Step 1: Write failing tests for the helper**

Cover these cases with mocked `globalThis.fetch` and fake timers or short timeout:
- Successful OSRM response with coordinates `[[106.8,-6.5],[106.9,-6.4]]` returns `[[-6.5,106.8],[-6.4,106.9]]`.
- OSRM `code: "NoRoute"` returns `null`.
- Non-OK fetch / network rejection returns `null`.
- Malformed or fewer-than-two coordinate pairs returns `null`.
- `AbortError` returns `null` without throwing.

- [ ] **Step 2: Run the tests and verify they fail because the helper does not exist**

Run the project's frontend test command if one exists; otherwise run:

```bash
node --test src/lib/routeService.test.js
```

Expected: cannot import/function missing.

- [ ] **Step 3: Implement `fetchRoadRoute` in `src/lib/routeService.js`**

Requirements:
- Build OSRM URL with `lng,lat;lng,lat` order, `overview=full&geometries=geojson`.
- Use `AbortController`; combine caller `signal` and timeout so both cancel the fetch.
- Return `null` for non-2xx, invalid JSON, `payload.code !== 'Ok'`, missing route/geometry, or fewer than 2 valid `[lng, lat]` pairs.
- Normalize each pair to `[lat, lng]`; reject out-of-range or non-finite values.
- Never throw for expected network/timeout/parse failures.

- [ ] **Step 4: Run the tests and verify they pass**

Expected: all helper tests PASS.

- [ ] **Step 5: Commit only this task's files**

```bash
git add src/lib/routeService.js src/lib/routeService.test.js
git commit -m "feat: add OSRM road route helper"
```

If the repo cannot run frontend tests yet, adjust this task to keep the helper pure and verify it with a one-off `node --input-type=module` assertion script; note that in the commit message.

---

### Task 2: Replace straight polylines with cached road geometry in `RouteMapView`

**Files:**
- Modify: `src/components/RouteMapView.jsx`
- Read: `src/lib/routeService.js`

**Interfaces:**
- Consumes: `fetchRoadRoute(originLatLng, buyerLatLng, { signal, timeoutMs })`
- Produces: road-shaped Leaflet polylines per route, with straight-line fallback

- [ ] **Step 1: Add a mounted routing cache and in-flight request tracking**

In `RouteMapView`:
- Keep a `routePathsRef` Map keyed by a stable route key (e.g. rounded origin + buyer coords).
- Keep a `routeRequestsRef` Map to abort/dedupe requests during effect cleanup.
- On the existing redraw effect, immediately render straight lines as today, then schedule OSRM fetch for any route key not yet resolved.
- When `fetchRoadRoute` resolves with geometry, set the cache entry and trigger a redraw; do not replace with `null` on failure (keep straight line).
- Respect current `selectedId` when drawing: road polyline uses the same selected/unselected color, weight, and dash style as the existing straight line.
- Abort pending requests when the effect re-runs or component unmounts.
- Include road path points in fit bounds if available, or keep endpoint-only fit bounds; ensure selecting a route still fits sensibly.

- [ ] **Step 2: Keep existing interactions intact**

Verify no regression in:
- origin and buyer circle markers
- tooltips and popups
- click selection from line/marker and side summary buttons
- 5-second polling redraws (cache prevents refetch/flicker)
- invalid coordinate skipping
- empty-state overlay
- `ResizeObserver` and map cleanup

- [ ] **Step 3: Add route context to the header only if minimal**

Optionally change the header text `Peta OpenStreetMap` to include `· jalur OSRM` only when at least one road route is loaded. Do not block or clutter the map.

- [ ] **Step 4: Run frontend build**

```bash
npm run build
```

Expected: Vite build succeeds with no warnings from changed files.

- [ ] **Step 5: Commit**

```bash
git add src/components/RouteMapView.jsx
git commit -m "feat: draw road-following routes on allocation map"
```

---

### Task 3: Verify against live data and failure fallback

**Files:**
- No code changes expected; update docs only if behavior differs.

- [ ] **Step 1: Run the app against the current pending offers**

Use the existing development servers and pending Cabai Rawit offers `TL-207` (B-01) and `TL-208` (B-02). Open the map tab and confirm:
- two polylines follow roads from Bogor warehouse to the buyers
- selecting each route highlights only the selected path
- summaries and approve buttons are unchanged
- route tooltips/popups still work

- [ ] **Step 2: Test fallback**

Block `router.project-osrm.org` in devtools (or temporarily stop network) and reload the map. Confirm:
- straight lines still appear
- no user-facing error toast
- selection/popups/approve buttons still work

- [ ] **Step 3: Verify polling behavior**

Leave the map open for at least 10 seconds while offers poll. Confirm no repeated visible flicker and no new OSRM requests for unchanged routes in the network panel.

- [ ] **Step 4: Run final checks**

```bash
npm run build
git diff --check
```

Expected: both pass.

- [ ] **Step 5: Commit docs/verification notes if any**

```bash
git add docs/superpowers/specs/2026-12-24-tanilink-road-following-route-map-design.md docs/superpowers/plans/2026-12-24-tanilink-road-following-route-map.md
git commit -m "docs: update road-following route map plan"
```
