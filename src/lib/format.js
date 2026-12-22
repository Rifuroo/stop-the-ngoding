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

const dateIdFormatter = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

// Parse at UTC noon so a YYYY-MM-DD never slips to the previous day in a negative-offset zone.
export function formatDateId(isoDate) {
  if (!isoDate) return isoDate ?? ''
  const parsed = new Date(`${isoDate}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return dateIdFormatter.format(parsed)
}
