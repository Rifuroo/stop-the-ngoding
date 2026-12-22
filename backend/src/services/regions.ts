export const COOPERATIVE_ORIGIN = {
  name: 'Gudang Koperasi (Bogor)',
  city: 'Bogor',
  latitude: -6.5971,
  longitude: 106.806,
}

export interface RegionsResponse {
  origin: typeof COOPERATIVE_ORIGIN
}

export async function getRegions(): Promise<RegionsResponse> {
  return { origin: COOPERATIVE_ORIGIN }
}
