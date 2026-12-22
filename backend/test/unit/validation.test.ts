import test from 'node:test'
import assert from 'node:assert/strict'
import { agentRunBody, logsQuery, rejectOfferBody, updateOfferBody } from '../../src/lib/validation.ts'

test('rejectOfferBody accepts an empty reason', () => {
  assert.deepEqual(rejectOfferBody.parse({ reason: '' }), { reason: '' })
})

test('rejectOfferBody accepts an omitted reason', () => {
  assert.deepEqual(rejectOfferBody.parse({}), {})
})

test('rejectOfferBody rejects a non-string reason', () => {
  assert.equal(rejectOfferBody.safeParse({ reason: 5 }).success, false)
})

test('updateOfferBody accepts a price and volume edit', () => {
  assert.deepEqual(updateOfferBody.parse({ offerPrice: 1000, volumeKg: 10 }), {
    offerPrice: 1000,
    volumeKg: 10,
  })
})

test('updateOfferBody rejects a price below 1000', () => {
  assert.equal(updateOfferBody.safeParse({ offerPrice: 999 }).success, false)
})

test('updateOfferBody rejects unknown keys', () => {
  assert.equal(updateOfferBody.safeParse({ offerPrice: 1000, status: 'sent' }).success, false)
})

test('agentRunBody rejects an empty prompt', () => {
  assert.equal(agentRunBody.safeParse({ prompt: '' }).success, false)
})

test('agentRunBody rejects a prompt over 500 characters', () => {
  assert.equal(agentRunBody.safeParse({ prompt: 'x'.repeat(501) }).success, false)
})

test('logsQuery defaults limit to 100', () => {
  assert.deepEqual(logsQuery.parse({}), { limit: 100 })
})

test('logsQuery coerces a query-string limit', () => {
  assert.deepEqual(logsQuery.parse({ limit: '25', offerId: 'TL-204' }), { limit: 25, offerId: 'TL-204' })
})
