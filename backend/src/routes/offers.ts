import type { FastifyInstance } from 'fastify'
import type { ZodType } from 'zod'
import { AppError } from '../errors.ts'
import { bulkApproveBody, rejectOfferBody, updateOfferBody } from '../lib/validation.ts'
import { getOffer, listOffers } from '../services/offerQueries.ts'
import { approveOffer, bulkApprove, rejectOffer, updateOffer } from '../services/offerMutations.ts'

// Zod failures are request validation, so they must be a 400 rather than the generic 500.
function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
      .join('; ')
    throw new AppError('VALIDATION_ERROR', message || 'Invalid request body', parsed.error.issues)
  }
  return parsed.data
}

export async function offerRoutes(server: FastifyInstance) {
  server.get('/offers', async () => listOffers())
  server.get<{ Params: { id: string } }>('/offers/:id', async (request) => getOffer(request.params.id))

  server.post<{ Params: { id: string } }>('/offers/:id/approve', async (request) =>
    approveOffer(request.params.id),
  )

  server.post<{ Params: { id: string } }>('/offers/:id/reject', async (request) => {
    const body = parseBody(rejectOfferBody, request.body ?? {})
    return rejectOffer(request.params.id, body.reason)
  })

  server.patch<{ Params: { id: string } }>('/offers/:id', async (request) => {
    const body = parseBody(updateOfferBody, request.body ?? {})
    return updateOffer(request.params.id, body)
  })

  server.post('/offers/bulk-approve', async (request) => {
    const body = parseBody(bulkApproveBody, request.body ?? {})
    return bulkApprove(body.commodityId)
  })
}
