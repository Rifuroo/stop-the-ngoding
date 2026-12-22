import type { FastifyInstance } from 'fastify'
import { getOffer, listOffers } from '../services/offerQueries.ts'

// Reads only. Mutations and /offers/bulk-approve belong to the mutation routes.
export async function offerRoutes(server: FastifyInstance) {
  server.get('/offers', async () => listOffers())
  server.get<{ Params: { id: string } }>('/offers/:id', async (request) => getOffer(request.params.id))
}
