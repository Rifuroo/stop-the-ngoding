import '../useTestDatabase.ts'
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { resetTestDatabase, testPool } from '../helpers.ts'
import { runWithTimeout } from '../../src/agent/runner.ts'
import { readMarketPrice, readFarmerStock } from '../../src/agent/tools.ts'

before(async () => {
  await resetTestDatabase()
})

async function createRun(prompt: string): Promise<string> {
  const rows = await testPool.query<{ id: string }>('insert into agent_runs (prompt) values ($1) returning id', [prompt])
  return rows.rows[0].id
}

async function readRun(runId: string) {
  const rows = await testPool.query<{ status: string; error: string | null }>(
    'select status, error from agent_runs where id = $1',
    [runId],
  )
  return rows.rows[0]
}

test('a run that outlives the timeout ends failed, not completed', async () => {
  const runId = await createRun('uji timeout')
  await runWithTimeout(
    runId,
    async function* (abortSignal) {
      await new Promise((resolve) => setTimeout(resolve, 150))
      assert.equal(abortSignal.aborted, true)
    },
    25,
  )

  const run = await readRun(runId)
  assert.equal(run.status, 'failed')
  assert.match(run.error ?? '', /batas waktu/)
  const offers = await testPool.query('select count(*)::int as n from offers where run_id = $1', [runId])
  assert.equal(offers.rows[0].n, 0)
})

test('a run inside the timeout ends completed', async () => {
  const runId = await createRun('uji selesai')
  await runWithTimeout(
    runId,
    async function* () {
      yield { ok: true }
    },
    5_000,
  )

  const run = await readRun(runId)
  assert.equal(run.status, 'completed')
  assert.equal(run.error, null)
})

test('an ADK error event fails the run instead of completing it', async () => {
  const runId = await createRun('uji error event')
  await runWithTimeout(runId, async function* () {
    yield { errorCode: '503', errorMessage: 'model overloaded' }
  })

  const run = await readRun(runId)
  assert.equal(run.status, 'failed')
  assert.match(run.error ?? '', /503.*model overloaded/)
})

test('concurrent tool calls get distinct trace seq', async () => {
  const runId = await createRun('uji paralel')
  await Promise.all([
    readMarketPrice({ commodityId: 'cabai_rawit_merah' }, runId),
    readFarmerStock({ commodityId: 'cabai_rawit_merah' }, runId),
  ])

  const rows = await testPool.query<{ seq: number }>(
    'select seq from offer_trace_steps where run_id = $1 order by seq',
    [runId],
  )
  assert.deepEqual(
    rows.rows.map((row) => row.seq),
    [1, 2],
  )
})

test('the trace index rejects a duplicate seq inside one run', async () => {
  const runId = await createRun('uji seq unik')
  await testPool.query(
    "insert into offer_trace_steps (run_id, seq, tool, result, status) values ($1, 1, 'uji', 'satu', 'done')",
    [runId],
  )
  await assert.rejects(
    testPool.query(
      "insert into offer_trace_steps (run_id, seq, tool, result, status) values ($1, 1, 'uji', 'dua', 'done')",
      [runId],
    ),
    (error: { code?: string }) => error.code === '23505',
  )
})

test('parallel trace writes all land with distinct seq', async () => {
  const runId = await createRun('uji paralel delapan')
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () => readMarketPrice({ commodityId: 'cabai_rawit_merah' }, runId)),
  )
  const rejected = results.filter((result) => result.status === 'rejected')
  assert.equal(rejected.length, 0, String(rejected[0]?.status === 'rejected' ? rejected[0].reason : ''))

  const rows = await testPool.query<{ seq: number }>(
    'select seq from offer_trace_steps where run_id = $1 order by seq',
    [runId],
  )
  assert.equal(rows.rows.length, 8)
  assert.equal(new Set(rows.rows.map((row) => row.seq)).size, 8)
})
