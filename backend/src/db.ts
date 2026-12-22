import pg from 'pg'
import { config } from './config.ts'

const { Pool } = pg

// Keep `date` (OID 1082) as the YYYY-MM-DD string pg sends; the default parser builds a JS Date shifted by timezone.
pg.types.setTypeParser(1082, (value) => value)

// sslmode in the URL overrides the ssl option and drops rejectUnauthorized, so strip it.
export function createPool(connectionString: string): pg.Pool {
  const url = new URL(connectionString)
  url.searchParams.delete('sslmode')
  return new Pool({
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: false },
    max: 10,
  })
}

export const pool = createPool(config.databaseUrl)

export async function query<T>(sql: string, params?: unknown[]): Promise<T[]> {
  const result = await pool.query(sql, params)
  return result.rows as T[]
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
