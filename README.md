# 🌍 EarthPulse — Live Global Telemetry Mashup HUD

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-339933?style=flat-square&logo=node.js&logoColor=white)
![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-22d3ee?style=flat-square)
![APIs](https://img.shields.io/badge/API%20Keys%20Required-None-34d399?style=flat-square)
![Renderer](https://img.shields.io/badge/3D%20Globe-HTML5%20Canvas-f59e0b?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-a78bfa?style=flat-square)

> **What is happening on Planet Earth *right this second*?**  
> **EarthPulse** turns your browser into a live, dark-mode **Mission Control HUD**—fusing real-time global earthquakes, the International Space Station's live orbit, NOAA space weather, and on-demand atmospheric & local-time probes onto a custom 60fps 3D orthographic globe with **zero external dependencies and zero API keys**.

---

## 📸 Live Preview

![EarthPulse Live Global Telemetry HUD](docs/screenshots/earthpulse-hud.png)

---

## ✨ Why EarthPulse Stands Out

- **🌐 Real 3D Orthographic Globe (Zero Libraries):** Renders 170+ real country borders (`world.geojson`) with precomputed spherical math, fast backface culling, smooth 3D horizon wrapping, drag-and-momentum orbit, and scroll zoom—built entirely on native HTML5 Canvas 2D.
- **☀️ Live 3D Day / Twilight / Night Lighting:** Physically shaded sunlit emerald-teal day hemisphere, glowing golden-orange sunrise/sunset twilight band, and deep midnight-indigo night hemisphere where **48 global city hubs** automatically light up in warm gold.
- **🛰️ Live ISS Tracking with Fading Comet Trail:** Tracks the International Space Station's real-time coordinates, altitude, velocity, and daylight/eclipse phase with a rotating target reticle and a temporary 90-second fading orbital tail.
- **🌋 Pulsing Seismic Shockwaves (USGS Live):** Streams 24-hour global earthquakes with animated magnitude-scaled shockwave ripples, a live minimum-magnitude filter slider, one-click `MAX QUAKE` focus, and direct links to official USGS event reports.
- **🎯 Smart Waypoint Auto-Select & Right-Side Inspector:** Click near any earthquake, city hub, or the ISS to automatically snap onto it and open a compact telemetry window on the right panel.
- **🌡️ Click Anywhere on Earth for Weather, Area Name & Live Local Time:** Click any random coordinate—land or open ocean—to drop a Surface Probe that reverse-geocodes the exact city/region/ocean name, fetches live Open-Meteo temperature/wind/humidity, and runs a **live ticking local clock** for that timezone.
- **🔊 Web Audio Telemetry Sonar:** Optional synthesized sci-fi audio engine (`SONAR: ON/OFF`) that turns earthquakes into magnitude-scaled sub-bass chimes and orbital/probe updates into crisp radar pings.

---

## 📡 Live Real-World Data Mashup (100% Free, Zero Keys)

| Stream | Live Public Source | Rendered Telemetry |
|---|---|---|
| **Global Earthquakes (24h)** | USGS Live GeoJSON API | Pulsing seismic rings, magnitude & depth feed, tsunami flag, USGS report links |
| **ISS Orbital Telemetry** | WhereTheISS.at API | Real-time lat/lon, altitude (~420 km), speed (~27,600 km/h), fading 90s comet trail |
| **Space Weather** | NOAA SWPC Planetary K-Index | Live geomagnetic storm scale (`G0`–`G5`) and 16-point Kp sparkline |
| **Surface Weather & Local Time** | Open-Meteo Live API | Real-time temperature, wind, humidity, sky condition, timezone & ticking local clock |
| **Global Area / Ocean Names** | BigDataCloud Reverse Geocode | Exact city/region/country or ocean/sea name for any clicked coordinate on Earth |

---

## 🚀 Quick Start (Localhost)

No `npm install`, no build step, and no `.env` API keys required.

```bash
git clone https://github.com/abbdullah-alt/earth-pulse.git
cd earth-pulse
npm start
```

Open **http://127.0.0.1:3456** in your browser.

---

## 🎮 Controls & Interactions

- **Drag** anywhere on the globe to spin Earth with smooth momentum.
- **Scroll** to zoom in/out (more city labels automatically appear as you zoom in).
- **Click near a waypoint** (earthquake, city hub, or ISS) to auto-select it and open the **Waypoint Inspector** on the right panel.
- **Click any open spot** on land or ocean to deploy a **Surface Probe** showing the area name, live weather, and ticking local time.
- Use the top HUD buttons (`SONAR`, `LOCK ISS`, `MAX QUAKE`, `SPIN`) and floating layer chips (`SEISMIC`, `ISS ORBIT`, `DAY/NIGHT`, `HUBS`) to customize your view.

---

## 🗂️ Architecture & Endpoints

```text
earth-pulse/
├── server.mjs                    # Zero-dependency Node.js HTTP server & API router
├── lib/
│   ├── cache.mjs                 # In-memory TTL cache with stale-while-fallback
│   └── feeds.mjs                 # Live USGS, ISS, NOAA SWPC, Open-Meteo & Geocode fetchers
├── docs/
│   └── screenshots/
│       └── earthpulse-hud.png    # Live HUD preview screenshot
└── public/
    ├── index.html                # 3-column Mission Control HUD layout
    ├── css/styles.css            # Dark-mode telemetry styling
    ├── data/world.geojson        # 170+ real country borders (Natural Earth 110m)
    └── js/
        ├── world-data.js         # 48 global city hubs & fallback continent outlines
        ├── api.js                # Frontend telemetry API client
        ├── globe.js              # 3D orthographic Canvas globe, lighting & waypoint picker
        ├── audio.js              # Web Audio API sonification synthesizer
        ├── hud.js                # Telemetry cards, Kp sparkline, local clocks & live ticker
        └── app.js                # App state, polling loops & control wiring
```

### Local API Endpoints

- `GET /api/health` — Server health & uptime
- `GET /api/quakes` — Normalized 24h USGS earthquake feed (60s TTL cache)
- `GET /api/iss` — Live ISS position, telemetry & 90s rolling trail (4s TTL cache)
- `GET /api/space-weather` — Live NOAA Planetary K-index & storm classification (3m TTL cache)
- `GET /api/weather?lat=<lat>&lon=<lon>` — Live Open-Meteo weather, timezone offset & reverse-geocoded area name (2m TTL cache)

---

## 📄 License

MIT © [abbdullah-alt](https://github.com/abbdullah-alt)
