import type { FastifyInstance } from 'fastify'
import { listCommodities, listMarketPrices } from '../services/market.ts'

export async function marketRoutes(server: FastifyInstance) {
  server.get('/market-prices', async () => listMarketPrices())
  server.get('/commodities', async () => listCommodities())
}
