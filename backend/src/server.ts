import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import { config } from './config.ts'
import { AppError } from './errors.ts'
import { healthRoutes } from './routes/health.ts'

export function buildServer(): FastifyInstance {
  const server = Fastify({ logger: { level: 'warn' } })

  server.register(cors, { origin: config.corsOrigin })

  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.httpStatus)
        .send({ error: { code: error.code, message: error.message, details: error.details ?? {} } })
    }
    server.log.error(error)
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Internal server error', details: {} } })
  })

  server.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found', details: {} } })
  })

  server.register(healthRoutes, { prefix: '/api' })

  return server
}
