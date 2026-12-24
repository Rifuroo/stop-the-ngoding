import { after } from 'node:test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { config } from '../src/config.ts'
import { createPool } from '../src/db.ts'

const testDatabaseUrl = config.testDatabaseUrl
if (!testDatabaseUrl) throw new Error('TEST_SUPABASE_DB_URL must be set to run database tests')

export const testPool = createPool(testDatabaseUrl)

// Node runs each test file in its own process, and every DB file rebuilds the schema.
// One session lock per file keeps those rebuilds from clobbering a running file.
const resetLockKey = 7232001
const lockClient = await testPool.connect()
// A file can wait minutes while other DB files rebuild the schema; Supabase's 2min
// statement_timeout would cancel the lock wait and fail the file even though the lock works.
await lockClient.query('set statement_timeout = 0')
await lockClient.query('select pg_advisory_lock($1)', [resetLockKey])

after(async () => {
  await lockClient.query('select pg_advisory_unlock($1)', [resetLockKey])
  lockClient.release()
  await testPool.end()
})

const supabaseDir = fileURLToPath(new URL('../supabase/', import.meta.url))
const sqlFiles = [
  'migrations/0001_schema.sql',
  'migrations/0002_functions.sql',
  'migrations/0003_trace_seq_unique.sql',
  'migrations/0004_buyer_coordinates.sql',
  'migrations/0005_commodity_sort_order.sql',
  'migrations/0006_market_price_unique.sql',
  'seed.sql',
]

// Rebuilds the schema from the same files migrate.sh applies, so tests never inherit prior state.
export async function resetTestDatabase(): Promise<void> {
  await testPool.query('drop schema if exists public cascade; create schema public;')
  for (const file of sqlFiles) {
    const sql = await readFile(`${supabaseDir}${file}`, 'utf8')
    await testPool.query(sql)
  }
}

export const seedIds = {
  pendingOfferId: 'TL-204',
  gateOfferId: 'TL-206',
}
