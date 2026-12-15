/**
 * Client-side API wrappers for EarthPulse live telemetry endpoints.
 */
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status}): ${url}`);
  return res.json();
}

export const api = {
  getQuakes: () => getJson('/api/quakes'),
  getIss: () => getJson('/api/iss'),
  getSpaceWeather: () => getJson('/api/space-weather'),
  getWeather: (lat, lon) =>
    getJson(`/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`)
};
