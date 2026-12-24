import { FunctionTool } from '@google/adk'
import { z } from 'zod'
import { query, withTransaction } from '../db.ts'
import { AppError, isPgError } from '../errors.ts'
import { computeFarmerNet, computeGate, type TraceStatus } from '../lib/money.ts'
import { listBuyers, listFarmers } from '../services/directory.ts'
import { listCommodities, listMarketPrices } from '../services/market.ts'

// One row per tool call. ADK runs same-turn tools in parallel, so a per-run advisory lock
// serializes seq assignment; the unique index is the safety net and one recomputed retry follows.
async function insertTraceRow(
  runId: string,
  tool: string,
  result: string,
  durationMs: number,
  status: TraceStatus,
): Promise<void> {
  await withTransaction(async (client) => {
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [runId])
    await client.query(
      `insert into offer_trace_steps (run_id, seq, tool, result, duration_ms, status)
       values ($1, coalesce((select max(seq) from offer_trace_steps where run_id = $1), 0) + 1, $2, $3, $4, $5)`,
      [runId, tool, result, durationMs, status],
    )
  })
}

async function writeTrace(
  runId: string | null | undefined,
  tool: string,
  result: string,
  durationMs: number,
  status: TraceStatus = 'done',
): Promise<void> {
  if (!runId) return
  try {
    await insertTraceRow(runId, tool, result, durationMs, status)
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    await insertTraceRow(runId, tool, result, durationMs, status)
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
}

// The seed writes declarations like get_market_price("cabai_rawit_merah", "Nasional"); keep that readable shape.
function traceLabel(name: string, args: Record<string, unknown>): string {
  const values = Object.values(args).filter((value) => value !== undefined && value !== null)
  return `${name}(${values.map((value) => JSON.stringify(value)).join(', ')})`
}

const numberId = new Intl.NumberFormat('id-ID')
const rupiah = (value: number) => `Rp ${numberId.format(value)}`

// The studio renders a trace result as-is, so each tool stores one short prose line. Slicing JSON
// would store an invalid blob and the UI could not tell a real value from a truncated one.
function summarizeTraceResult(name: string, args: Record<string, unknown>, value: unknown): string {
  const summary = ((): string => {
    switch (name) {
      case 'get_market_price': {
        const row = value as MarketPriceToolResult
        const window = row.windowDays > 0 ? ` ${row.windowDays} hari` : ''
        return `${rupiah(row.price)}/kg (${row.delta > 0 ? '+' : ''}${row.delta}%${window}) di ${row.region}`
      }
      case 'check_farmer_stock': {
        const row = value as FarmerStockToolResult
        return `${row.availableKg} kg tersedia dari ${row.lots.length} lot`
      }
      case 'query_buyers': {
        const row = value as MatchingBuyersToolResult
        const matches = row.suggestedSplit.map((part) => `${part.buyerId} (maks ${part.maxOrderKg} kg)`)
        const list = matches.length > 0 ? `: ${matches.join(', ')}` : ''
        const leftover = row.unallocatedKg > 0 ? `; ${row.unallocatedKg} kg belum teralokasi` : ''
        return `${row.buyers.length} pembeli cocok${list}${leftover}`
      }
      case 'calculate_offer': {
        const row = value as CalculateOfferToolResult
        return `Net petani ${rupiah(row.farmerNet)}; gate ${row.gateLevel}`
      }
      case 'policy_guardrail': {
        const row = value as PriceGuardrailToolResult
        const position = row.allowed ? 'sesuai acuan' : 'di bawah acuan'
        return `${rupiah(row.offerPrice)}/kg ${position} ${rupiah(row.marketRefPrice)}/kg`
      }
      case 'draft_offer_message':
        return `Draf pesan ${String(args.volumeKg)} kg untuk ${String(args.buyerId)} siap`
      case 'submit_offer_drafts': {
        const row = value as { offerIds: string[] }
        return `${row.offerIds.length} draf dibuat: ${row.offerIds.join(', ')}`
      }
      default: {
        const json = JSON.stringify(value) ?? ''
        return json.length <= 280 ? json : 'Hasil terlalu besar untuk dicatat'
      }
    }
  })()
  // Clipping prose stays readable; clipping JSON does not.
  return summary.length <= 300 ? summary : `${summary.slice(0, 297)}...`
}

async function withTrace<T>(
  runId: string | null | undefined,
  name: string,
  args: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = performance.now()
  try {
    const value = await run()
    await writeTrace(runId, traceLabel(name, args), summarizeTraceResult(name, args, value), Math.round(performance.now() - startedAt))
    return value
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await writeTrace(runId, traceLabel(name, args), message, Math.round(performance.now() - startedAt), 'error')
    throw error
  }
}

async function referencePrice(commodityId: string) {
  const market = await listMarketPrices()
  const row = market.find((item) => item.id === commodityId)
  if (!row) throw new AppError('NOT_FOUND', `Komoditas ${commodityId} tidak dikenal`)
  return row
}

async function buyer(buyerId: string) {
  const found = (await listBuyers()).find((item) => item.id === buyerId)
  if (!found) throw new AppError('NOT_FOUND', `Pembeli ${buyerId} tidak dikenal`)
  return found
}

async function commodityName(commodityId: string): Promise<string> {
  const found = (await listCommodities()).find((item) => item.id === commodityId)
  if (!found) throw new AppError('NOT_FOUND', `Komoditas ${commodityId} tidak dikenal`)
  return found.name
}

export interface MarketPriceToolResult {
  commodityId: string
  name: string
  price: number
  delta: number
  unit: string
  region: string
  stockKg: number
  windowDays: number
  summary: string
}

export async function readMarketPrice(
  { commodityId }: { commodityId: string },
  runId?: string | null,
): Promise<MarketPriceToolResult> {
  return withTrace(runId, 'get_market_price', { commodityId }, async () => {
    const row = await referencePrice(commodityId)
    const summary = `Rp ${row.price}/kg (${row.delta > 0 ? '+' : ''}${row.delta}%) di ${row.region}`
    return {
      commodityId: row.id,
      name: row.name,
      price: row.price,
      delta: row.delta,
      unit: row.unit,
      region: row.region,
      stockKg: row.stockKg,
      windowDays: Math.max(row.sparkline.length - 1, 0),
      summary,
    }
  })
}

export interface FarmerStockToolResult {
  commodityId: string
  availableKg: number
  lots: Array<{ farmerId: string; farmer: string; lotId: string; quality: string | null; availableKg: number; harvestDate: string | null }>
}

export async function readFarmerStock(
  { commodityId }: { commodityId: string },
  runId?: string | null,
): Promise<FarmerStockToolResult> {
  return withTrace(runId, 'check_farmer_stock', { commodityId }, async () => {
    const farmers = await listFarmers()
    const lots = farmers
      .filter((farmer) => farmer.commodityId === commodityId)
      .flatMap((farmer) =>
        farmer.lots.map((lot) => ({
          farmerId: farmer.id,
          farmer: farmer.name,
          lotId: lot.lotId,
          quality: lot.quality,
          availableKg: lot.availableKg,
          harvestDate: lot.harvestDate,
        })),
      )
    return {
      commodityId,
      availableKg: lots.reduce((sum, lot) => sum + lot.availableKg, 0),
      lots,
    }
  })
}

export interface MatchingBuyersToolResult {
  buyers: Array<{ buyerId: string; name: string; city: string; channel: string; maxOrderKg: number; reliability: number }>
  suggestedSplit: Array<{ buyerId: string; name: string; volumeKg: number; maxOrderKg: number }>
  unallocatedKg: number
}

export async function findMatchingBuyers(
  { commodityId, volumeKg }: { commodityId: string; volumeKg: number },
  runId?: string | null,
): Promise<MatchingBuyersToolResult> {
  return withTrace(runId, 'query_buyers', { commodityId, volumeKg }, async () => {
    const name = await commodityName(commodityId)
    const buyers = (await listBuyers()).filter((item) => item.commodities.includes(name))
    // Most reliable first: each buyer takes what fits its max order.
    const ordered = [...buyers].sort((left, right) => right.reliability - left.reliability)
    let remainingKg = volumeKg
    const suggestedSplit: MatchingBuyersToolResult['suggestedSplit'] = []
    for (const item of ordered) {
      if (remainingKg <= 0) break
      const take = Math.min(remainingKg, item.maxOrderKg)
      suggestedSplit.push({ buyerId: item.id, name: item.name, volumeKg: take, maxOrderKg: item.maxOrderKg })
      remainingKg -= take
    }
    return {
      buyers: buyers.map((item) => ({
        buyerId: item.id,
        name: item.name,
        city: item.city,
        channel: item.channel,
        maxOrderKg: item.maxOrderKg,
        reliability: item.reliability,
      })),
      suggestedSplit,
      unallocatedKg: remainingKg,
    }
  })
}

export interface CalculateOfferToolResult {
  commodityId: string
  buyerId: string
  volumeKg: number
  offerPrice: number
  marketRefPrice: number
  logisticsCost: number
  grossAmount: number
  farmerNet: number
  percentVsMarket: number
  status: string
  gateLevel: string
}

export async function calculateOffer(
  args: { commodityId: string; buyerId: string; offerPrice: number; volumeKg: number; deliveryDate?: string },
  runId?: string | null,
): Promise<CalculateOfferToolResult> {
  return withTrace(runId, 'calculate_offer', { ...args }, async () => {
    const [market, chosenBuyer] = await Promise.all([referencePrice(args.commodityId), buyer(args.buyerId)])
    const grossAmount = args.offerPrice * args.volumeKg
    const gate = computeGate(args.offerPrice, market.price)
    return {
      commodityId: args.commodityId,
      buyerId: args.buyerId,
      volumeKg: args.volumeKg,
      offerPrice: args.offerPrice,
      marketRefPrice: market.price,
      logisticsCost: chosenBuyer.logisticsCost,
      grossAmount,
      farmerNet: computeFarmerNet(args.offerPrice, args.volumeKg, chosenBuyer.logisticsCost),
      percentVsMarket: Number((((args.offerPrice - market.price) / market.price) * 100).toFixed(1)),
      status: gate.status,
      gateLevel: gate.gateLevel,
    }
  })
}

export interface PriceGuardrailToolResult {
  commodityId: string
  offerPrice: number
  marketRefPrice: number
  allowed: boolean
  warning: string
}

export async function checkPriceGuardrail(
  { commodityId, offerPrice }: { commodityId: string; offerPrice: number },
  runId?: string | null,
): Promise<PriceGuardrailToolResult> {
  return withTrace(runId, 'policy_guardrail', { commodityId, offerPrice }, async () => {
    const market = await referencePrice(commodityId)
    const allowed = offerPrice >= market.price
    return {
      commodityId,
      offerPrice,
      marketRefPrice: market.price,
      allowed,
      warning: allowed
        ? `Harga Rp ${offerPrice}/kg sesuai atau di atas acuan Rp ${market.price}/kg`
        : `Harga Rp ${offerPrice}/kg di bawah acuan Rp ${market.price}/kg: wajib konfirmasi manual`,
    }
  })
}

export async function draftOfferMessage(
  args: { buyerId: string; commodityId: string; volumeKg: number; offerPrice: number; deliveryDate?: string },
  runId?: string | null,
): Promise<{ messageDraft: string }> {
  return withTrace(runId, 'draft_offer_message', { ...args }, async () => {
    const [chosenBuyer, name] = await Promise.all([buyer(args.buyerId), commodityName(args.commodityId)])
    const schedule = args.deliveryDate ? ` pada ${args.deliveryDate}` : ''
    const messageDraft = [
      `Halo ${chosenBuyer.name},`,
      '',
      `Kami dari Koperasi Tani Makmur (Bogor) siap mengirim ${args.volumeKg} kg ${name}${schedule}.`,
      '',
      `Volume: ${args.volumeKg} kg`,
      `Harga penawaran: Rp ${args.offerPrice}/kg`,
      `Total nilai: Rp ${args.offerPrice * args.volumeKg} (termasuk pengiriman)`,
      '',
      'Mohon balas pesan ini jika penawaran dapat dikunci. Terima kasih.',
    ].join('\n')
    return { messageDraft }
  })
}

export interface SubmitOfferDraftsInput {
  commodityId: string
  buyerId: string
  offerPrice: number
  volumeKg: number
  deliveryDate?: string
  splitNote?: string
  reasons?: string[]
  messageDraft?: string
}

const statusBySqlState: Record<string, 'NOT_FOUND' | 'CONFLICT' | 'BUSINESS_RULE'> = {
  PT404: 'NOT_FOUND',
  PT409: 'CONFLICT',
  PT422: 'BUSINESS_RULE',
}

// create_offer_drafts() is one statement, so a failed draft rolls back every row it wrote.
export async function submitOfferDrafts({
  runId,
  offers,
}: {
  runId: string | null
  offers: SubmitOfferDraftsInput[]
}): Promise<{ offerIds: string[] }> {
  return withTrace(runId, 'submit_offer_drafts', { offers }, async () => {
    try {
      const rows = await query<{ offer_id: string }>(
        'select create_offer_drafts($1::uuid, $2::jsonb, $3) as offer_id',
        [runId, JSON.stringify(offers), 'Agen'],
      )
      return { offerIds: rows.map((row) => row.offer_id) }
    } catch (error) {
      if (isPgError(error)) {
        const code = statusBySqlState[error.code]
        if (code) throw new AppError(code, error.message)
      }
      throw error
    }
  })
}

const commodityArg = z.string().min(1).describe('ID komoditas, mis. "cabai_rawit_merah"')

// ADK tools: the Zod schema is what the model sees; execute calls the same functions the tests use.
export function buildAgentTools(runId: string) {
  return [
    new FunctionTool({
      name: 'get_market_price',
      description: 'Harga acuan pasar terbaru, delta, dan stok tersedia untuk satu komoditas.',
      parameters: z.object({ commodityId: commodityArg }),
      execute: async (args) => readMarketPrice(args, runId),
    }),
    new FunctionTool({
      name: 'check_farmer_stock',
      description: 'Total kg tersedia setelah reservasi, beserta daftar lot dan tanggal panen.',
      parameters: z.object({ commodityId: commodityArg }),
      execute: async (args) => readFarmerStock(args, runId),
    }),
    new FunctionTool({
      name: 'query_buyers',
      description: 'Pembeli yang menerima komoditas ini, batas order mingguan, dan saran pecah volume.',
      parameters: z.object({ commodityId: commodityArg, volumeKg: z.int().min(10) }),
      execute: async (args) => findMatchingBuyers(args, runId),
    }),
    new FunctionTool({
      name: 'calculate_offer',
      description: 'Hitung ongkir, bruto, net petani, persen vs acuan, dan status gerbang dari data pembeli.',
      parameters: z.object({
        commodityId: commodityArg,
        buyerId: z.string().min(1),
        offerPrice: z.int().min(1000),
        volumeKg: z.int().min(10),
        deliveryDate: z.string().optional(),
      }),
      execute: async (args) => calculateOffer(args, runId),
    }),
    new FunctionTool({
      name: 'policy_guardrail',
      description: 'Periksa apakah harga penawaran berada di bawah acuan pasar.',
      parameters: z.object({ commodityId: commodityArg, offerPrice: z.int().min(1000) }),
      execute: async (args) => checkPriceGuardrail(args, runId),
    }),
    new FunctionTool({
      name: 'draft_offer_message',
      description: 'Buat teks draf pesan penawaran deterministik untuk pembeli.',
      parameters: z.object({
        commodityId: commodityArg,
        buyerId: z.string().min(1),
        offerPrice: z.int().min(1000),
        volumeKg: z.int().min(10),
        deliveryDate: z.string().optional(),
      }),
      execute: async (args) => draftOfferMessage(args, runId),
    }),
    new FunctionTool({
      name: 'submit_offer_drafts',
      description: 'Simpan draf penawaran final dan reservasi stok secara atomik. Gagal total bila stok kurang.',
      parameters: z.object({
        offers: z
          .array(
            z.object({
              commodityId: commodityArg,
              buyerId: z.string().min(1),
              offerPrice: z.int().min(1000),
              volumeKg: z.int().min(10),
              deliveryDate: z.string().optional(),
              splitNote: z.string().optional(),
              reasons: z.array(z.string()).optional(),
              messageDraft: z.string().optional(),
            }),
          )
          .min(1),
      }),
      execute: async (args) => submitOfferDrafts({ runId, offers: args.offers }),
    }),
  ]
}
