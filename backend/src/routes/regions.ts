import type { FastifyInstance } from 'fastify'
import { getRegions } from '../services/regions.ts'

export async function regionRoutes(server: FastifyInstance) {
  server.get('/regions', async () => getRegions())
}
