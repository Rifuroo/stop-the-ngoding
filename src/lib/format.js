export function formatRp(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value)
}

export function getPriceDiff(offer) {
  const diff = offer.offerPrice - offer.marketRefPrice
  const pct = (diff / offer.marketRefPrice) * 100
  return { diff, pct }
}
