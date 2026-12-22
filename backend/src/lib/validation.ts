import { z } from 'zod'

// All request bodies reject unknown keys (controller decision 7).

export const rejectOfferBody = z.strictObject({
  // Empty or whitespace-only reason is accepted; docs/backend-plan.md §5.3 and reject_offer() substitute the default.
  reason: z.string().optional(),
})

// docs/backend-plan.md §5.3: only price and volume are editable; at least one must be present.
export const updateOfferBody = z
  .strictObject({
    offerPrice: z.int().min(1000).optional(),
    volumeKg: z.int().min(10).optional(),
  })
  .refine((body) => body.offerPrice !== undefined || body.volumeKg !== undefined, {
    message: 'offerPrice or volumeKg is required',
  })

export const bulkApproveBody = z.strictObject({
  commodityId: z.string().min(1),
})

export const agentRunBody = z.strictObject({
  prompt: z.string().min(1).max(500),
})

// Query strings arrive as strings, so limit is coerced; absent means the newest 100 logs.
export const logsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offerId: z.string().min(1).optional(),
})

export type RejectOfferBody = z.infer<typeof rejectOfferBody>
export type UpdateOfferBody = z.infer<typeof updateOfferBody>
export type BulkApproveBody = z.infer<typeof bulkApproveBody>
export type AgentRunBody = z.infer<typeof agentRunBody>
export type LogsQuery = z.infer<typeof logsQuery>
