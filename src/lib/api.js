const BASE_URL = import.meta.env.VITE_API_URL || '/api'

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

async function request(method, path, body) {
  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('NETWORK', 'Tidak dapat menghubungi server', 0)
  }

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(
      payload?.error?.code ?? 'INTERNAL',
      payload?.error?.message ?? 'Permintaan gagal',
      response.status,
    )
  }
  return payload
}

export function apiGet(path) {
  return request('GET', path)
}

export function apiSend(method, path, body) {
  return request(method, path, body)
}

export const fetchMarketPrices = () => apiGet('/market-prices')
export const fetchOffers = () => apiGet('/offers')
export const fetchOffer = (id) => apiGet(`/offers/${encodeURIComponent(id)}`)
export const fetchFarmers = () => apiGet('/farmers')
export const fetchBuyers = () => apiGet('/buyers')
export const fetchLogs = (params = {}) => apiGet(`/logs?${new URLSearchParams(params)}`)

export const approveOffer = (id) => apiSend('POST', `/offers/${encodeURIComponent(id)}/approve`)
export const rejectOffer = (id, reason) =>
  apiSend('POST', `/offers/${encodeURIComponent(id)}/reject`, reason ? { reason } : {})
export const updateOffer = (id, patch) =>
  apiSend('PATCH', `/offers/${encodeURIComponent(id)}`, patch)
export const bulkApprove = (commodityId) =>
  apiSend('POST', '/offers/bulk-approve', { commodityId })

export const startAgentRun = (prompt) => apiSend('POST', '/agent/runs', { prompt })
export const fetchAgentRun = (runId) => apiGet(`/agent/runs/${encodeURIComponent(runId)}`)
