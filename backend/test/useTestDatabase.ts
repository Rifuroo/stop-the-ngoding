// Routes open their pool from SUPABASE_DB_URL, so tests must point it at the test database before
// src/config.ts is evaluated. Import this module first in test files; ESM runs imports in order.
if (!process.env.NODE_TEST_CONTEXT) throw new Error('useTestDatabase.ts is only for test runs')

const testDatabaseUrl = process.env.TEST_SUPABASE_DB_URL
if (!testDatabaseUrl) throw new Error('TEST_SUPABASE_DB_URL must be set to run database tests')
process.env.SUPABASE_DB_URL = testDatabaseUrl
