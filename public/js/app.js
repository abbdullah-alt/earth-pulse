import { api } from './api.js';
import { EarthGlobe } from './globe.js?v=15';
import { TelemetrySonar } from './audio.js';
import {
  renderClock,
  renderQuakePanel,
  renderIssPanel,
  renderSpaceWeatherPanel,
  renderWaypointCard,
  renderWeatherProbe,
  renderTicker
} from './hud.js?v=11';

const state = {
  quakesData: null,
  issData: null,
  spaceData: null,
  activeWeather: null,
  minMag: 1.0
};

const sonar = new TelemetrySonar();

const globe = new EarthGlobe(document.getElementById('globe-canvas'), {
  onManualDrag: () => syncAutoRotateBtn(),
  onWaypointSelect: async (wp) => {
    if (wp.type === 'quake') sonar.playQuakePulse(wp.data.mag);
    else if (wp.type === 'iss') sonar.playIssPing();
    else sonar.playProbePing();

    renderWaypointCard(wp, null);

    if (wp.type === 'hub' || wp.type === 'quake') {
      try {
        const weather = await api.getWeather(wp.lat, wp.lon);
        state.activeWeather = weather;
        if (wp.type === 'hub') renderWaypointCard(wp, weather);
        renderWeatherProbe(weather);
      } catch (err) {
        console.error('Waypoint weather fetch failed:', err);
      }
    }
  },
  onProbeClick: async (lat, lon) => {
    document.getElementById('waypoint-card')?.classList.add('hidden');
    sonar.playProbePing();
    const coordsEl = document.getElementById('probe-coords');
    const bodyEl = document.getElementById('probe-body');
    coordsEl.textContent = `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
    bodyEl.innerHTML = '<div class="loading-row">Fetching Open-Meteo surface telemetry...</div>';
    try {
      const weather = await api.getWeather(lat, lon);
      state.activeWeather = weather;
      if (globe.probePin) {
        globe.probePin.label = weather.areaName;
      }
      renderWeatherProbe(weather);
    } catch (err) {
      bodyEl.innerHTML = `<div class="loading-row">Probe error: ${err.message}</div>`;
    }
  }
});

function focusQuake(q) {
  globe.focusOn(q.lat, q.lon);
  globe.selectedWaypoint = { type: 'quake', data: q, lat: q.lat, lon: q.lon };
  renderWaypointCard(globe.selectedWaypoint);
  syncAutoRotateBtn();
  sonar.playQuakePulse(q.mag);
}

function syncAutoRotateBtn() {
  const btn = document.getElementById('btn-autorotate');
  btn.textContent = globe.autoRotate ? 'SPIN: ON' : 'SPIN: OFF';
  btn.classList.toggle('active', globe.autoRotate);
}

async function refreshQuakes() {
  try {
    const data = await api.getQuakes();
    state.quakesData = data;
    globe.quakes = data.quakes || [];
    renderQuakePanel(data, state.minMag, focusQuake);
    renderTicker(state);
  } catch (err) {
    console.error('Quake refresh failed:', err);
  }
}

async function refreshIss() {
  try {
    const data = await api.getIss();
    state.issData = data;
    globe.iss = data;
    renderIssPanel(data);
    renderTicker(state);
    sonar.playIssPing();
  } catch (err) {
    console.error('ISS refresh failed:', err);
  }
}

async function refreshSpaceWeather() {
  try {
    const data = await api.getSpaceWeather();
    state.spaceData = data;
    globe.spaceWeather = data;
    renderSpaceWeatherPanel(data);
    renderTicker(state);
  } catch (err) {
    console.error('Space weather refresh failed:', err);
  }
}

// Wire controls
document.getElementById('btn-close-wp')?.addEventListener('click', () => {
  document.getElementById('waypoint-card')?.classList.add('hidden');
  globe.selectedWaypoint = null;
});

document.getElementById('btn-audio').addEventListener('click', (e) => {
  const active = sonar.toggle();
  const btn = e.currentTarget;
  btn.classList.toggle('active', active);
  btn.innerHTML = `<span class="btn-dot"></span> SONAR: ${active ? 'ON' : 'OFF'}`;
});

document.getElementById('btn-lock-iss').addEventListener('click', () => {
  if (!state.issData) return;
  globe.focusOn(state.issData.lat, state.issData.lon);
  syncAutoRotateBtn();
  sonar.playIssPing();
});

document.getElementById('btn-max-quake').addEventListener('click', () => {
  const maxQ = state.quakesData?.maxQuake;
  if (!maxQ) return;
  focusQuake(maxQ);
});

document.getElementById('btn-autorotate').addEventListener('click', () => {
  globe.autoRotate = !globe.autoRotate;
  syncAutoRotateBtn();
});

document.getElementById('min-mag-slider').addEventListener('input', (e) => {
  state.minMag = parseFloat(e.target.value);
  globe.minMag = state.minMag;
  document.getElementById('min-mag-label').textContent = state.minMag.toFixed(1);
  if (state.quakesData) {
    renderQuakePanel(state.quakesData, state.minMag, focusQuake);
  }
});

document.querySelectorAll('.layer-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const key = chip.dataset.layer;
    globe.layers[key] = !globe.layers[key];
    chip.classList.toggle('active', globe.layers[key]);
  });
});

// Boot live loops
renderClock(state.activeWeather);
setInterval(() => renderClock(state.activeWeather), 1000);

refreshQuakes();
refreshIss();
refreshSpaceWeather();

setInterval(refreshIss, 5_000);
setInterval(refreshQuakes, 60_000);
setInterval(refreshSpaceWeather, 180_000);
