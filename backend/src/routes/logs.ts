import type { FastifyInstance } from 'fastify'
import { AppError } from '../errors.ts'
import { logsQuery } from '../lib/validation.ts'
import { listAuditLogs } from '../services/auditLogs.ts'

export async function logRoutes(server: FastifyInstance) {
  server.get('/logs', async (request) => {
    const parsed = logsQuery.safeParse(request.query)
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid log query', parsed.error.issues)
    }
    return listAuditLogs(parsed.data)
  })
}
