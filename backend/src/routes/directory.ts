import type { FastifyInstance } from 'fastify'
import { listBuyers, listFarmers } from '../services/directory.ts'

export async function directoryRoutes(server: FastifyInstance) {
  server.get('/farmers', async () => listFarmers())
  server.get('/buyers', async () => listBuyers())
}
