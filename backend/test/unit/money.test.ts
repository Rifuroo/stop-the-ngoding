import test from 'node:test'
import assert from 'node:assert/strict'
import { computeDelta, computeFarmerNet, computeGate } from '../../src/lib/money.ts'

test('computeGate flags an offer below the market reference price', () => {
  assert.deepEqual(computeGate(47000, 48000), { status: 'gate_price_low', gateLevel: 'elevated' })
})

test('computeGate accepts an offer equal to the reference price', () => {
  assert.deepEqual(computeGate(48000, 48000), { status: 'pending_approval', gateLevel: 'standard' })
})

test('computeGate accepts an offer above the reference price', () => {
  assert.deepEqual(computeGate(49000, 48000), { status: 'pending_approval', gateLevel: 'standard' })
})

test('computeFarmerNet subtracts logistics from gross', () => {
  assert.equal(computeFarmerNet(49000, 150, 450000), 6900000)
})

test('computeDelta returns the percent change across the sparkline', () => {
  assert.equal(computeDelta([100, 102]), 2)
})

test('computeDelta returns 0 for a single point', () => {
  assert.equal(computeDelta([100]), 0)
})

test('computeDelta returns 0 for an empty sparkline', () => {
  assert.equal(computeDelta([]), 0)
})
