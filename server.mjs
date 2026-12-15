import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchEarthquakes,
  fetchIssTelemetry,
  fetchSpaceWeather,
  fetchLocalWeather
} from './lib/feeds.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function serveStatic(res, urlPath) {
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const content = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (pathname === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'EarthPulse HUD',
        uptimeSec: Math.round(process.uptime()),
        timestamp: Date.now()
      });
    }

    if (pathname === '/api/quakes') {
      return sendJson(res, 200, await fetchEarthquakes());
    }

    if (pathname === '/api/iss') {
      return sendJson(res, 200, await fetchIssTelemetry());
    }

    if (pathname === '/api/space-weather') {
      return sendJson(res, 200, await fetchSpaceWeather());
    }

    if (pathname === '/api/weather') {
      const lat = reqUrl.searchParams.get('lat');
      const lon = reqUrl.searchParams.get('lon');
      if (lat === null || lon === null) {
        return sendJson(res, 400, { error: 'Missing lat or lon query parameters' });
      }
      const weather = await fetchLocalWeather(lat, lon);
      return sendJson(res, 200, weather);
    }

    await serveStatic(res, pathname);
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  EARTHPULSE // LIVE GLOBAL TELEMETRY HUD`);
  console.log(`  Running locally at: http://${HOST}:${PORT}\n`);
});
