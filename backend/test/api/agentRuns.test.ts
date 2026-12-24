import '../useTestDatabase.ts'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { buildServer } from '../../src/server.ts'
import { config } from '../../src/config.ts'
import { resetTestDatabase, testPool } from '../helpers.ts'
import type { AgentRunResponse } from '../../src/services/agentRunStore.ts'

const server = buildServer()

before(async () => {
  await resetTestDatabase()
})

after(async () => {
  await server.close()
})

// Polls like the frontend does; returns the first terminal state or throws.
async function pollRun(runId: string): Promise<AgentRunResponse> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const response = await server.inject({ method: 'GET', url: `/api/agent/runs/${runId}` })
    assert.equal(response.statusCode, 200)
    const run = response.json<AgentRunResponse>()
    if (run.status === 'completed' || run.status === 'failed') return run
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Run ${runId} did not reach a terminal state`)
}

test('POST /api/agent/runs validates the prompt', async () => {
  const response = await server.inject({ method: 'POST', url: '/api/agent/runs', payload: { prompt: '' } })
  assert.equal(response.statusCode, 400)
  assert.equal(response.json().error.code, 'VALIDATION_ERROR')
})

test('GET /api/agent/runs/:runId is 404 for an unknown run', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/agent/runs/00000000-0000-0000-0000-000000000000' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.json().error.code, 'NOT_FOUND')
})

test('a run without GEMINI_API_KEY ends failed with no offers and no outbox', async (t) => {
  const originalKey = config.geminiApiKey
  config.geminiApiKey = undefined
  t.after(() => {
    config.geminiApiKey = originalKey
  })

  const created = await server.inject({
    method: 'POST',
    url: '/api/agent/runs',
    payload: { prompt: 'Anggota panen cabai rawit 100 kg.' },
  })
  assert.equal(created.statusCode, 202)
  const { runId } = created.json<{ runId: string }>()

  const final = await pollRun(runId)
  assert.equal(final.status, 'failed')
  assert.match(final.error ?? '', /GEMINI_API_KEY/)
  assert.deepEqual(final.offers, [])
  assert.deepEqual(final.trace, [])

  const offers = await testPool.query("select count(*)::int as n from offers where run_id = $1", [runId])
  assert.equal(offers.rows[0].n, 0)
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id > 'TL-206'")
  assert.equal(outbox.rows[0].n, 0)
})

test('GET /api/offers/:id merges the trace written under the offer run id', async () => {
  const run = await testPool.query<{ id: string }>("insert into agent_runs (prompt, status) values ('uji trace offer', 'completed') returning id")
  const runId = run.rows[0].id
  await testPool.query(
    `insert into offer_trace_steps (run_id, seq, tool, result, duration_ms, status) values
       ($1, 1, 'get_market_price("cabai_rawit_merah")', 'Rp 48.000/kg', 12, 'done'),
       ($1, 2, 'submit_offer_drafts("sukses")', 'Draf dibuat', 30, 'done')`,
    [runId],
  )
  const draft = await testPool.query<{ offer_id: string }>(
    `select create_offer_drafts($1, $2::jsonb, 'Agen') as offer_id`,
    [runId, JSON.stringify([{ commodityId: 'cabai_rawit_merah', buyerId: 'B-01', offerPrice: 48000, volumeKg: 10 }])],
  )

  const response = await server.inject({ method: 'GET', url: `/api/offers/${draft.rows[0].offer_id}` })
  assert.equal(response.statusCode, 200)
  const offer = response.json<{ trace: Array<{ tool: string }> }>()
  assert.deepEqual(
    offer.trace.map((step) => step.tool),
    ['get_market_price("cabai_rawit_merah")', 'submit_offer_drafts("sukses")'],
  )
})
