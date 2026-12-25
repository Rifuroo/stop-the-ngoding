import test from 'node:test'
import assert from 'node:assert/strict'
import { parseVsMarket, computeBuyerScore, scoreTier, scoreLabel } from './buyerScore.js'

const base = { reliability: 98, avgPriceVsMarket: '+2.1%', logisticsCost: 450000 }

test('parseVsMarket reads signed percent strings and tolerates garbage', () => {
  assert.equal(parseVsMarket('+2.1%'), 2.1)
  assert.equal(parseVsMarket('-4.2%'), -4.2)
  assert.equal(parseVsMarket('0.0%'), 0)
  assert.equal(parseVsMarket('5'), 5)
  assert.equal(parseVsMarket(undefined), 0)
  assert.equal(parseVsMarket('n/a'), 0)
})

test('computeBuyerScore weights reliability, price and cost', () => {
  const s = computeBuyerScore(base)
  assert.equal(s.reliability, 98)
  assert.equal(s.price, 60.5)   // 50 + 2.1*5
  assert.equal(s.cost, 55)      // 100 - 450000/10000
  assert.equal(s.total, 80.3)   // 98*0.55 + 60.5*0.30 + 55*0.15 = 53.9 + 18.15 + 8.25
})

test('computeBuyerScore clamps extremes and never returns NaN', () => {
  const hi = computeBuyerScore({ reliability: 98, avgPriceVsMarket: '+50%', logisticsCost: 0 })
  assert.equal(hi.price, 100)
  assert.equal(hi.cost, 100)
  const lo = computeBuyerScore({ reliability: 0, avgPriceVsMarket: '-50%', logisticsCost: 2000000 })
  assert.equal(lo.price, 0)
  assert.equal(lo.cost, 0)
  const empty = computeBuyerScore({})
  assert.ok(Number.isFinite(empty.total))
  assert.ok(empty.total >= 0 && empty.total <= 100)
})

test('scoreTier and scoreLabel map thresholds', () => {
  assert.equal(scoreTier(85), 'recommended')
  assert.equal(scoreTier(84.9), 'ok')
  assert.equal(scoreTier(70), 'ok')
  assert.equal(scoreTier(69.9), 'review')
  assert.equal(scoreLabel('recommended'), 'Direkomendasikan')
  assert.equal(scoreLabel('ok'), 'Layak')
  assert.equal(scoreLabel('review'), 'Perlu ditinjau')
})
