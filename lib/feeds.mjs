import { TtlCache } from './cache.mjs';

const cache = new TtlCache();
const issTrail = [];
const MAX_TRAIL_POINTS = 24;
const TRAIL_TTL_MS = 90_000;

const WMO_CODES = {
  0: 'Clear Sky',
  1: 'Mainly Clear',
  2: 'Partly Cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime Fog',
  51: 'Light Drizzle',
  53: 'Moderate Drizzle',
  55: 'Dense Drizzle',
  61: 'Slight Rain',
  63: 'Moderate Rain',
  65: 'Heavy Rain',
  71: 'Slight Snow',
  73: 'Moderate Snow',
  75: 'Heavy Snow',
  80: 'Rain Showers',
  81: 'Heavy Showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm + Hail',
  99: 'Severe Hailstorm'
};

async function fetchJson(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'EarthPulse-Telemetry-HUD/1.0' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchEarthquakes() {
  const key = 'usgs_quakes';
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    const data = await fetchJson(
      'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson'
    );
    const features = Array.isArray(data.features) ? data.features : [];
    const quakes = features
      .filter((f) => f.geometry && Array.isArray(f.geometry.coordinates))
      .map((f) => {
        const [lon, lat, depth] = f.geometry.coordinates;
        const p = f.properties || {};
        return {
          id: f.id,
          mag: typeof p.mag === 'number' ? Number(p.mag.toFixed(1)) : 0,
          place: p.place || 'Unknown region',
          time: p.time || Date.now(),
          depthKm: typeof depth === 'number' ? Number(depth.toFixed(1)) : 0,
          lat: Number(lat.toFixed(3)),
          lon: Number(lon.toFixed(3)),
          tsunami: Boolean(p.tsunami),
          url: p.url || ''
        };
      })
      .sort((a, b) => b.time - a.time);

    const maxQuake = quakes.reduce(
      (best, q) => (q.mag > (best?.mag ?? -1) ? q : best),
      null
    );

    const payload = {
      source: 'USGS Live GeoJSON (24h)',
      live: true,
      updatedAt: Date.now(),
      count: quakes.length,
      significantCount: quakes.filter((q) => q.mag >= 4.5).length,
      maxQuake,
      quakes: quakes.slice(0, 140)
    };
    cache.set(key, payload, 60_000);
    return payload;
  } catch (err) {
    const stale = cache.getStale(key);
    if (stale) return { ...stale, stale: true };
    return {
      source: 'USGS Fallback',
      live: false,
      error: err.message,
      updatedAt: Date.now(),
      count: 0,
      significantCount: 0,
      maxQuake: null,
      quakes: []
    };
  }
}

export async function fetchIssTelemetry() {
  const key = 'iss_telemetry';
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    const data = await fetchJson(
      'https://api.wheretheiss.at/v1/satellites/25544'
    );
    const point = {
      lat: Number(data.latitude.toFixed(4)),
      lon: Number(data.longitude.toFixed(4)),
      altitudeKm: Number(data.altitude.toFixed(1)),
      velocityKmh: Math.round(data.velocity),
      footprintKm: Math.round(data.footprint || 4500),
      visibility: data.visibility || 'daylight',
      timestamp: (data.timestamp || Math.floor(Date.now() / 1000)) * 1000
    };

    const nowMs = Date.now();
    while (issTrail.length && nowMs - issTrail[0].t > TRAIL_TTL_MS) {
      issTrail.shift();
    }
    const last = issTrail[issTrail.length - 1];
    if (!last || Math.abs(last.lat - point.lat) > 0.01 || Math.abs(last.lon - point.lon) > 0.01) {
      issTrail.push({ lat: point.lat, lon: point.lon, t: nowMs });
      if (issTrail.length > MAX_TRAIL_POINTS) issTrail.shift();
    }

    const payload = {
      source: 'WhereTheISS.at Live Orbit',
      live: true,
      updatedAt: Date.now(),
      ...point,
      trail: [...issTrail]
    };
    cache.set(key, payload, 4_000);
    return payload;
  } catch (err) {
    const stale = cache.getStale(key);
    if (stale) return { ...stale, stale: true };
    // Smooth orbital estimate fallback if upstream is unreachable
    const t = Date.now() / 1000;
    const period = 5560; // ~92.6 min ISS orbital period
    const phase = (t % period) / period;
    const lat = Number((51.6 * Math.sin(phase * Math.PI * 2)).toFixed(4));
    const lon = Number((((((t / 240) % 360) + 540) % 360) - 180).toFixed(4));
    const nowMs = Date.now();
    while (issTrail.length && nowMs - issTrail[0].t > TRAIL_TTL_MS) {
      issTrail.shift();
    }
    const lastEst = issTrail[issTrail.length - 1];
    if (!lastEst || Math.abs(lastEst.lat - lat) > 0.01 || Math.abs(lastEst.lon - lon) > 0.01) {
      issTrail.push({ lat, lon, t: nowMs });
      if (issTrail.length > MAX_TRAIL_POINTS) issTrail.shift();
    }
    return {
      source: 'Orbital Estimator (Offline Fallback)',
      live: false,
      error: err.message,
      updatedAt: nowMs,
      lat,
      lon,
      altitudeKm: 418.5,
      velocityKmh: 27580,
      footprintKm: 4510,
      visibility: 'daylight',
      timestamp: nowMs,
      trail: [...issTrail]
    };
  }
}

function classifyKp(kp) {
  if (kp >= 9) return { scale: 'G5', label: 'Extreme Storm', color: '#ff2a5f' };
  if (kp >= 8) return { scale: 'G4', label: 'Severe Storm', color: '#ff4d4d' };
  if (kp >= 7) return { scale: 'G3', label: 'Strong Storm', color: '#ff7b29' };
  if (kp >= 6) return { scale: 'G2', label: 'Moderate Storm', color: '#ffb82e' };
  if (kp >= 5) return { scale: 'G1', label: 'Minor Storm', color: '#ffe047' };
  if (kp >= 4) return { scale: 'G0+', label: 'Active Aurora', color: '#38f2af' };
  return { scale: 'G0', label: 'Quiet Magnetosphere', color: '#22d3ee' };
}

export async function fetchSpaceWeather() {
  const key = 'noaa_kp';
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    const rows = await fetchJson(
      'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
    );
    // Row 0 is header: ["time_tag","Kp","a_running","station_count"]
    const parsed = (Array.isArray(rows) ? rows.slice(1) : [])
      .map((r) => ({
        time: r[0],
        kp: parseFloat(r[1])
      }))
      .filter((r) => !Number.isNaN(r.kp));

    const recent = parsed.slice(-16);
    const latest = recent[recent.length - 1] || { time: new Date().toISOString(), kp: 2.0 };
    const status = classifyKp(latest.kp);

    const payload = {
      source: 'NOAA SWPC Planetary K-Index',
      live: true,
      updatedAt: Date.now(),
      kp: Number(latest.kp.toFixed(2)),
      timeTag: latest.time,
      scale: status.scale,
      label: status.label,
      color: status.color,
      auroraLatitude: Math.max(45, Math.round(67 - latest.kp * 2.2)),
      history: recent
    };
    cache.set(key, payload, 180_000);
    return payload;
  } catch (err) {
    const stale = cache.getStale(key);
    if (stale) return { ...stale, stale: true };
    const status = classifyKp(2.3);
    return {
      source: 'NOAA Fallback',
      live: false,
      error: err.message,
      updatedAt: Date.now(),
      kp: 2.3,
      timeTag: new Date().toISOString(),
      ...status,
      auroraLatitude: 62,
      history: []
    };
  }
}

async function fetchAreaName(lat, lon) {
  try {
    const url =
      `https://api.bigdatacloud.net/data/reverse-geocode-client` +
      `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&localityLanguage=en`;
    const g = await fetchJson(url, 4000);
    const city = g.city || g.locality || '';
    const region = g.principalSubdivision || '';
    const country = g.countryName || '';
    const parts = [city, region, country].filter(Boolean);
    // Deduplicate consecutive identical parts (e.g., "Tokyo, Tokyo, Japan")
    const unique = parts.filter((v, i) => i === 0 || v.toLowerCase() !== parts[i - 1].toLowerCase());
    if (unique.length) return unique.join(', ');

    const ocean = g.localityInfo?.informative?.find((x) =>
      /ocean|sea|bay|gulf|strait|channel|antarctica/i.test(x.name || '')
    );
    if (ocean?.name) return ocean.name;
    return g.continent || 'Open Ocean';
  } catch {
    return null;
  }
}

export async function fetchLocalWeather(lat, lon) {
  const clampedLat = Math.max(-90, Math.min(90, Number(lat)));
  const clampedLon = Math.max(-180, Math.min(180, Number(lon)));
  if (Number.isNaN(clampedLat) || Number.isNaN(clampedLon)) {
    throw new Error('Invalid coordinates');
  }

  const key = `weather_${clampedLat.toFixed(1)}_${clampedLon.toFixed(1)}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${clampedLat.toFixed(3)}` +
    `&longitude=${clampedLon.toFixed(3)}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,weather_code,is_day` +
    `&timezone=auto`;

  const [data, areaName] = await Promise.all([
    fetchJson(url),
    fetchAreaName(clampedLat, clampedLon)
  ]);
  const c = data.current || {};
  const isGenericGmt = !data.timezone || data.timezone === 'GMT' || data.timezone === 'UTC';
  const offsetSec = isGenericGmt
    ? Math.round(clampedLon / 15) * 3600
    : (typeof data.utc_offset_seconds === 'number' ? data.utc_offset_seconds : 0);

  const payload = {
    source: 'Open-Meteo Live',
    live: true,
    lat: clampedLat,
    lon: clampedLon,
    areaName: areaName || (!isGenericGmt ? data.timezone.replace(/_/g, ' ') : 'Open Ocean'),
    timezone: data.timezone || 'UTC',
    utcOffsetSeconds: offsetSec,
    temperatureC: c.temperature_2m,
    humidityPct: c.relative_humidity_2m,
    windKmh: c.wind_speed_10m,
    windDirDeg: c.wind_direction_10m,
    isDay: Boolean(c.is_day),
    condition: WMO_CODES[c.weather_code] || 'Atmospheric Data'
  };
  cache.set(key, payload, 120_000);
  return payload;
}
