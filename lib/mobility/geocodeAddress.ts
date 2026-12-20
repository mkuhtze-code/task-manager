/**
 * Geocode one address with the same Google provider the Travel geocode route
 * uses. Returns null when the provider has no match rather than inventing a
 * point.
 */
export async function geocodeAddress(
  address: string,
  apiKey: string,
): Promise<{ lat: number; lng: number; formattedAddress?: string } | null> {
  const trimmed = address.trim();
  if (!trimmed || !apiKey) return null;
  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(trimmed)}&key=${apiKey}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const payload = await response.json() as {
      status?: string;
      results?: Array<{ formatted_address?: string; geometry?: { location?: { lat?: unknown; lng?: unknown } } }>;
    };
    if (payload.status !== 'OK') return null;
    const hit = payload.results?.[0];
    const loc = hit?.geometry?.location;
    if (typeof loc?.lat !== 'number' || !Number.isFinite(loc.lat) ||
        typeof loc?.lng !== 'number' || !Number.isFinite(loc.lng)) return null;
    return { lat: loc.lat, lng: loc.lng, ...(hit?.formatted_address ? { formattedAddress: hit.formatted_address } : {}) };
  } catch {
    return null;
  }
}
