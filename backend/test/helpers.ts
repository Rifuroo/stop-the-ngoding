import { after } from 'node:test'
import { config } from '../src/config.ts'
import { createPool } from '../src/db.ts'

const testDatabaseUrl = config.testDatabaseUrl
if (!testDatabaseUrl) throw new Error('TEST_SUPABASE_DB_URL must be set to run database tests')

export const testPool = createPool(testDatabaseUrl)

after(async () => {
  await testPool.end()
})
