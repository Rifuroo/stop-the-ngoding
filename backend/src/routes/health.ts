import type { FastifyInstance } from 'fastify'
import { query } from '../db.ts'
import { AppError } from '../errors.ts'

export async function healthRoutes(server: FastifyInstance) {
  server.get('/health', async () => {
    try {
      await query('select 1')
    } catch (error) {
      server.log.error(error)
      throw new AppError('INTERNAL', 'Database unavailable', undefined, 503)
    }
    return { ok: true, database: 'up' }
  })
}
