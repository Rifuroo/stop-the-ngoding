import type { FastifyInstance } from 'fastify'
import { AppError } from '../errors.ts'
import { agentRunBody } from '../lib/validation.ts'
import { createRateLimiter } from '../lib/rateLimit.ts'
import { createRun, getRun } from '../services/agentRunStore.ts'
import { runAgent } from '../agent/runner.ts'

const checkAgentRunLimit = createRateLimiter(5, 60_000)

export async function agentRunRoutes(server: FastifyInstance) {
  server.post('/agent/runs', async (request, reply) => {
    const limit = checkAgentRunLimit(request.ip || 'unknown')
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      throw new AppError(
        'RATE_LIMITED',
        `Terlalu banyak permintaan agen. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
        { retryAfterSeconds: limit.retryAfterSeconds },
      )
    }

    const parsed = agentRunBody.safeParse(request.body ?? {})
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
        .join('; ')
      throw new AppError('VALIDATION_ERROR', message || 'Invalid request body', parsed.error.issues)
    }

    const runId = await createRun(parsed.data.prompt)
    // Fire and forget: the HTTP response must return before the agent finishes.
    void runAgent(parsed.data.prompt, runId).catch((error: unknown) => {
      server.log.error(error)
    })
    return reply.status(202).send({ runId })
  })

  server.get<{ Params: { runId: string } }>('/agent/runs/:runId', async (request) => getRun(request.params.runId))
}
