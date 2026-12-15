/**
 * DOM rendering helpers for the EarthPulse HUD panels and ticker.
 */
function formatAgo(timestampMs) {
  const diffMin = Math.max(0, Math.round((Date.now() - timestampMs) / 60_000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  return `${hrs}h ${diffMin % 60}m ago`;
}

export function formatLocationTime(weather) {
  if (!weather) return '--:--:--';
  const now = new Date();
  const tz = weather.timezone;
  const isRealIana = tz && tz !== 'GMT' && tz !== 'UTC' && tz.includes('/');

  if (isRealIana) {
    try {
      const timeStr = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      }).format(now);
      const dayStr = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      }).format(now);
      return `${timeStr} · ${dayStr}`;
    } catch {
      // fall through to offset calculation
    }
  }

  const offsetSec = typeof weather.utcOffsetSeconds === 'number'
    ? weather.utcOffsetSeconds
    : Math.round((weather.lon || 0) / 15) * 3600;
  const shifted = new Date(now.getTime() + offsetSec * 1000);
  const hh = shifted.getUTCHours();
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = String(hh % 12 || 12).padStart(2, '0');
  const hrs = offsetSec / 3600;
  const sign = hrs >= 0 ? '+' : '';
  return `${h12}:${mm}:${ss} ${ampm} · UTC${sign}${hrs}`;
}

export function renderClock(activeWeather = null) {
  const el = document.getElementById('utc-clock');
  if (el) {
    const now = new Date();
    el.textContent = now.toISOString().slice(11, 19) + ' UTC';
  }
  if (activeWeather) {
    const timeText = formatLocationTime(activeWeather);
    const probeTimeEl = document.getElementById('probe-local-time');
    if (probeTimeEl) probeTimeEl.textContent = timeText;
    const wpTimeEl = document.getElementById('wp-local-time');
    if (wpTimeEl) wpTimeEl.textContent = timeText;
  }
}

export function renderQuakePanel(data, minMag, onSelectQuake) {
  const countEl = document.getElementById('top-quake-count');
  const sigEl = document.getElementById('quake-sig-summary');
  const listEl = document.getElementById('quake-list');

  countEl.textContent = String(data.count ?? 0);
  sigEl.textContent = `M4.5+: ${data.significantCount ?? 0}`;

  const filtered = (data.quakes || []).filter((q) => q.mag >= minMag);
  if (!filtered.length) {
    listEl.innerHTML = '<div class="loading-row">No earthquakes above selected magnitude.</div>';
    return;
  }

  listEl.innerHTML = '';
  for (const q of filtered.slice(0, 45)) {
    const item = document.createElement('div');
    item.className = 'quake-item';
    const magClass = q.mag >= 4.5 ? 'mag-high' : q.mag >= 2.5 ? 'mag-mid' : 'mag-low';

    item.innerHTML = `
      <div class="mag-box ${magClass}">${q.mag.toFixed(1)}</div>
      <div style="min-width:0">
        <div class="quake-place" title="${q.place}">${q.place}</div>
        <div class="quake-meta mono">${q.depthKm} km deep · ${formatAgo(q.time)}</div>
      </div>
    `;
    item.addEventListener('click', () => onSelectQuake(q));
    listEl.appendChild(item);
  }
}

export function renderIssPanel(iss) {
  document.getElementById('top-iss-speed').textContent = `${iss.velocityKmh.toLocaleString()} km/h`;
  document.getElementById('iss-lat').textContent = `${iss.lat.toFixed(3)}°`;
  document.getElementById('iss-lon').textContent = `${iss.lon.toFixed(3)}°`;
  document.getElementById('iss-alt').textContent = `${iss.altitudeKm} km`;
  document.getElementById('iss-footprint').textContent = `${iss.footprintKm.toLocaleString()} km`;
  document.getElementById('iss-vis').textContent = String(iss.visibility || 'ORBIT').toUpperCase();
}

export function renderSpaceWeatherPanel(sw) {
  const kpStr = `Kp ${sw.kp.toFixed(1)}`;
  const topKp = document.getElementById('top-kp-index');
  topKp.textContent = `${kpStr} (${sw.scale})`;
  topKp.style.color = sw.color;

  const big = document.getElementById('kp-big');
  big.textContent = kpStr;
  big.style.color = sw.color;

  document.getElementById('kp-scale').textContent = sw.scale;
  document.getElementById('kp-label').textContent = sw.label;
  document.getElementById('aurora-lat').textContent = `±${sw.auroraLatitude}° LAT`;

  const barsEl = document.getElementById('kp-bars');
  barsEl.innerHTML = '';
  const history = sw.history && sw.history.length ? sw.history : [{ kp: sw.kp }];
  for (const h of history) {
    const bar = document.createElement('div');
    bar.className = 'kp-bar';
    const pct = Math.max(10, Math.min(100, (h.kp / 9) * 100));
    bar.style.height = `${pct}%`;
    bar.style.background = h.kp >= 5 ? '#ff3366' : h.kp >= 4 ? '#f59e0b' : '#34d399';
    bar.title = `Kp ${h.kp} (${h.time || ''})`;
    barsEl.appendChild(bar);
  }
}

export function renderWaypointCard(wp, weather = null) {
  const card = document.getElementById('waypoint-card');
  const titleEl = document.getElementById('wp-title');
  const bodyEl = document.getElementById('wp-body');
  if (!card || !wp) return;

  card.classList.remove('hidden');

  if (wp.type === 'quake') {
    const q = wp.data;
    const badgeClass = q.mag >= 4.5 ? 'badge-amber' : 'badge-cyan';
    titleEl.innerHTML = `SEISMIC WAYPOINT <span class="badge ${badgeClass}">M${q.mag.toFixed(1)}</span>`;
    bodyEl.innerHTML = `
      <div class="wp-headline">${q.place}</div>
      <div class="telemetry-grid">
        <div class="kv"><span class="k">MAGNITUDE</span><span class="v mono">M${q.mag.toFixed(1)}</span></div>
        <div class="kv"><span class="k">DEPTH</span><span class="v mono">${q.depthKm} km</span></div>
        <div class="kv"><span class="k">COORDS</span><span class="v mono">${q.lat.toFixed(2)}°, ${q.lon.toFixed(2)}°</span></div>
        <div class="kv"><span class="k">DETECTED</span><span class="v mono">${formatAgo(q.time)}</span></div>
      </div>
      ${q.tsunami ? '<div class="small mono" style="color:#ff3366">TSUNAMI ADVISORY FLAGGED</div>' : ''}
      ${q.url ? `<a class="wp-link" href="${q.url}" target="_blank" rel="noopener">OPEN USGS EVENT REPORT ↗</a>` : ''}
    `;
    return;
  }

  if (wp.type === 'iss') {
    const iss = wp.data;
    titleEl.innerHTML = `ORBITAL WAYPOINT <span class="badge badge-cyan">ISS LIVE</span>`;
    bodyEl.innerHTML = `
      <div class="wp-headline">International Space Station</div>
      <div class="telemetry-grid">
        <div class="kv"><span class="k">ALTITUDE</span><span class="v mono">${iss.altitudeKm} km</span></div>
        <div class="kv"><span class="k">SPEED</span><span class="v mono">${iss.velocityKmh.toLocaleString()} km/h</span></div>
        <div class="kv"><span class="k">POSITION</span><span class="v mono">${iss.lat.toFixed(2)}°, ${iss.lon.toFixed(2)}°</span></div>
        <div class="kv"><span class="k">SOLAR PHASE</span><span class="v mono">${String(iss.visibility || 'ORBIT').toUpperCase()}</span></div>
      </div>
    `;
    return;
  }

  // City / Global Hub waypoint
  const hub = wp.data;
  titleEl.innerHTML = `HUB WAYPOINT <span class="badge badge-emerald">CITY</span>`;
  const weatherHtml = weather
    ? `
      <div class="kv">
        <span class="k">LOCAL TIME</span>
        <span class="v mono" id="wp-local-time" style="color:#fde047">${formatLocationTime(weather)}</span>
      </div>
      <div class="telemetry-grid">
        <div class="kv"><span class="k">TEMP</span><span class="v mono">${weather.temperatureC}°C</span></div>
        <div class="kv"><span class="k">WIND</span><span class="v mono">${weather.windKmh} km/h</span></div>
        <div class="kv"><span class="k">HUMIDITY</span><span class="v mono">${weather.humidityPct}%</span></div>
        <div class="kv"><span class="k">SKY</span><span class="v mono" style="font-size:0.72rem">${weather.condition}</span></div>
      </div>`
    : `<div class="muted small mono">Fetching live Open-Meteo telemetry...</div>`;

  bodyEl.innerHTML = `
    <div class="wp-headline">${hub.name}</div>
    <div class="muted small mono">${hub.lat.toFixed(2)}°, ${hub.lon.toFixed(2)}°</div>
    ${weatherHtml}
  `;
}

export function renderWeatherProbe(weather) {
  const coordsEl = document.getElementById('probe-coords');
  const bodyEl = document.getElementById('probe-body');
  coordsEl.textContent = `${weather.lat.toFixed(2)}°, ${weather.lon.toFixed(2)}°`;

  bodyEl.innerHTML = `
    <div class="wp-headline">${weather.areaName || 'Surface Location'}</div>
    <div class="kv">
      <span class="k">LOCAL TIME</span>
      <span class="v mono" id="probe-local-time" style="color:#fde047">${formatLocationTime(weather)}</span>
    </div>
    <div style="display:flex;align-items:baseline;justify-content:space-between">
      <div class="probe-temp mono">${weather.temperatureC}°C</div>
      <div class="mono small muted">${weather.condition}</div>
    </div>
    <div class="telemetry-grid">
      <div class="kv">
        <span class="k">WIND</span>
        <span class="v mono">${weather.windKmh} km/h</span>
      </div>
      <div class="kv">
        <span class="k">HUMIDITY</span>
        <span class="v mono">${weather.humidityPct}%</span>
      </div>
      <div class="kv">
        <span class="k">PHASE</span>
        <span class="v mono">${weather.isDay ? 'DAYLIGHT' : 'NIGHT'}</span>
      </div>
      <div class="kv">
        <span class="k">ZONE</span>
        <span class="v mono" style="font-size:0.72rem">${weather.timezone}</span>
      </div>
    </div>
  `;
}

export function renderTicker({ quakesData, issData, spaceData }) {
  const parts = [];
  if (issData) {
    parts.push(
      `[ISS] ${issData.lat.toFixed(2)}°, ${issData.lon.toFixed(2)}° @ ${issData.altitudeKm} km (${issData.velocityKmh.toLocaleString()} km/h)`
    );
  }
  if (spaceData) {
    parts.push(`[NOAA SOLAR] Kp ${spaceData.kp.toFixed(1)} · ${spaceData.scale} ${spaceData.label}`);
  }
  if (quakesData?.maxQuake) {
    const m = quakesData.maxQuake;
    parts.push(`[MAX QUAKE 24H] M${m.mag.toFixed(1)} ${m.place} (${m.depthKm} km deep)`);
  }
  if (quakesData?.quakes?.length) {
    for (const q of quakesData.quakes.slice(0, 6)) {
      parts.push(`[USGS] M${q.mag.toFixed(1)} ${q.place}`);
    }
  }
  const el = document.getElementById('live-ticker');
  if (el && parts.length) {
    el.textContent = parts.join('   ///   ');
  }
}
