export function buildNavigationQuery({
  latitude,
  longitude,
  fallback,
}: {
  latitude?: number | null;
  longitude?: number | null;
  fallback: string;
}) {
  return latitude != null && longitude != null ? `${latitude},${longitude}` : fallback;
}

export function buildGoogleMapsUrl(query: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildWazeUrl(query: string, latitude?: number | null, longitude?: number | null) {
  return latitude != null && longitude != null
    ? `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`
    : `https://waze.com/ul?q=${encodeURIComponent(query)}&navigate=yes`;
}
