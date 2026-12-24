import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchRoadRoute } from './routeService.js'

const ORIGIN = [-6.5971, 106.806]
const BUYER = [-6.2615, 106.8106]

function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

function withFetch(fakeFetch, run) {
  const original = globalThis.fetch
  globalThis.fetch = fakeFetch
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = original
    })
}

test('fetches a driving route and swaps OSRM [lng, lat] into Leaflet [lat, lng]', async () => {
  const calls = []
  await withFetch(
    async (url, init) => {
      calls.push({ url: String(url), init })
      return jsonResponse({
        code: 'Ok',
        routes: [
          {
            geometry: {
              coordinates: [
                [106.806, -6.5971],
                [106.81, -6.5],
                [106.8106, -6.2615],
              ],
            },
          },
        ],
      })
    },
    async () => {
      const result = await fetchRoadRoute(ORIGIN, BUYER)
      assert.deepEqual(result, [
        [-6.5971, 106.806],
        [-6.5, 106.81],
        [-6.2615, 106.8106],
      ])
    },
  )
  assert.equal(calls.length, 1)
  assert.match(calls[0].url, /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\//)
  assert.match(calls[0].url, /106\.806,-6\.5971;106\.8106,-6\.2615\?overview=full&geometries=geojson$/)
})

test('returns null when OSRM finds no route', async () => {
  await withFetch(
    async () => jsonResponse({ code: 'NoRoute', routes: [] }),
    async () => {
      assert.equal(await fetchRoadRoute(ORIGIN, BUYER), null)
    },
  )
})

test('returns null on network rejection and non-OK responses', async () => {
  await withFetch(
    async () => {
      throw new TypeError('network down')
    },
    async () => {
      assert.equal(await fetchRoadRoute(ORIGIN, BUYER), null)
    },
  )
  await withFetch(
    async () => jsonResponse({ code: 'Ok' }, { status: 503 }),
    async () => {
      assert.equal(await fetchRoadRoute(ORIGIN, BUYER), null)
    },
  )
})

test('returns null for malformed geometry or too few points', async () => {
  await withFetch(
    async () =>
      jsonResponse({
        code: 'Ok',
        routes: [{ geometry: { coordinates: [[106.806, -6.5971]] } }],
      }),
    async () => {
      assert.equal(await fetchRoadRoute(ORIGIN, BUYER), null)
    },
  )
  await withFetch(
    async () =>
      jsonResponse({
        code: 'Ok',
        routes: [{ geometry: { coordinates: [[106.806, 'x'], [106.81, -6.5]] } }],
      }),
    async () => {
      assert.equal(await fetchRoadRoute(ORIGIN, BUYER), null)
    },
  )
})

test('returns null instead of throwing when the request is aborted', async () => {
  const controller = new AbortController()
  controller.abort()
  await withFetch(
    async (_url, init) => {
      if (init.signal?.aborted) {
        const error = new Error('aborted')
        error.name = 'AbortError'
        throw error
      }
      return jsonResponse({ code: 'Ok', routes: [] })
    },
    async () => {
      assert.equal(await fetchRoadRoute(ORIGIN, BUYER, { signal: controller.signal }), null)
    },
  )
})

test('returns null for invalid points without calling fetch', async () => {
  let called = false
  await withFetch(
    async () => {
      called = true
      return jsonResponse({ code: 'Ok', routes: [] })
    },
    async () => {
      assert.equal(await fetchRoadRoute([999, 106.8], BUYER), null)
      assert.equal(await fetchRoadRoute(ORIGIN, null), null)
    },
  )
  assert.equal(called, false)
})
