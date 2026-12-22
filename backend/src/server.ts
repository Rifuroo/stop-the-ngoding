import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import { config } from './config.ts'
import { AppError } from './errors.ts'
import { healthRoutes } from './routes/health.ts'
import { marketRoutes } from './routes/market.ts'
import { offerRoutes } from './routes/offers.ts'
import { directoryRoutes } from './routes/directory.ts'
import { logRoutes } from './routes/logs.ts'
import { agentRunRoutes } from './routes/agentRuns.ts'
import { regionRoutes } from './routes/regions.ts'

export function buildServer(): FastifyInstance {
  const server = Fastify({ logger: { level: 'warn' } })

  // PATCH is not in @fastify/cors's default allow-list, so the browser preflight for an offer edit
  // would fail even though the same PATCH works from curl.
  server.register(cors, { origin: config.corsOrigin, methods: ['GET', 'HEAD', 'POST', 'PATCH'] })

  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.httpStatus)
        .send({ error: { code: error.code, message: error.message, details: error.details ?? {} } })
    }
    // Fastify's own request errors (bad JSON, unsupported media type) are client mistakes, not 500s.
    const clientError = error as { statusCode?: number; message?: string }
    const status = clientError.statusCode ?? 500
    if (status < 500) {
      return reply
        .status(status)
        .send({ error: { code: 'VALIDATION_ERROR', message: clientError.message ?? 'Invalid request', details: {} } })
    }
    server.log.error(error)
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Internal server error', details: {} } })
  })

  server.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found', details: {} } })
  })

  server.register(healthRoutes, { prefix: '/api' })
  server.register(marketRoutes, { prefix: '/api' })
  server.register(offerRoutes, { prefix: '/api' })
  server.register(directoryRoutes, { prefix: '/api' })
  server.register(logRoutes, { prefix: '/api' })
  server.register(agentRunRoutes, { prefix: '/api' })
  server.register(regionRoutes, { prefix: '/api' })

  return server
}
