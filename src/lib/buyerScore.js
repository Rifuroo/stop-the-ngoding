export function parseVsMarket(text) {
  const n = parseFloat(String(text ?? '').replace('%', ''))
  return Number.isFinite(n) ? n : 0
}

export function clamp(n) {
  return Math.min(100, Math.max(0, n))
}

export function computeBuyerScore(buyer) {
  const reliability = clamp(Number(buyer?.reliability) || 0)
  const price = clamp(50 + parseVsMarket(buyer?.avgPriceVsMarket) * 5)
  const cost = clamp(100 - (Number(buyer?.logisticsCost) || 0) / 10000)
  const total = Math.round((reliability * 0.55 + price * 0.30 + cost * 0.15) * 10) / 10
  return { total, reliability, price, cost }
}

export function scoreTier(total) {
  if (total >= 85) return 'recommended'
  if (total >= 70) return 'ok'
  return 'review'
}

export function scoreLabel(tier) {
  return tier === 'recommended' ? 'Direkomendasikan' : tier === 'ok' ? 'Layak' : 'Perlu ditinjau'
}
