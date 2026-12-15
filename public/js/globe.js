import { WORLD_LANDMASSES, MAJOR_HUBS } from './world-data.js?v=8';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/**
 * Pure Canvas 2D Orthographic 3D Globe Renderer with:
 * - Drag rotation + momentum + scroll zoom
 * - Live solar day/night terminator
 * - Dynamic NOAA Aurora oval rings
 * - Pulsing USGS earthquake shockwaves
 * - Live ISS orbital ground track & target lock reticle
 * - Click-to-lat/lon inverse orthographic projection for weather probing
 */
export class EarthGlobe {
  constructor(canvas, { onProbeClick, onWaypointSelect, onManualDrag } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onProbeClick = onProbeClick;
    this.onWaypointSelect = onWaypointSelect;
    this.onManualDrag = onManualDrag;

    this.rotLon = 20;
    this.rotLat = 18;
    this.velLon = 0;
    this.velLat = 0;
    this.zoom = 1.0;
    this.autoRotate = true;

    this.layers = {
      quakes: true,
      iss: true,
      terminator: true,
      hubs: true
    };

    this.quakes = [];
    this.minMag = 1.0;
    this.iss = null;
    this.spaceWeather = { kp: 2.0, auroraLatitude: 63, color: '#38f2af' };
    this.probePin = null;
    this.selectedWaypoint = null;

    this.dragging = false;
    this.activePointerId = null;
    this.dragMoved = false;
    this.lastX = 0;
    this.lastY = 0;

    this.stars = Array.from({ length: 220 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.45 + 0.25,
      a: Math.random() * 0.65 + 0.25,
      hue: Math.random() > 0.8 ? '255, 232, 200' : Math.random() > 0.5 ? '186, 230, 253' : '226, 232, 240'
    }));

    this.countryRings = null;
    this.countryLabels = [];
    this._loadWorldGeoJson();

    // Small offscreen lighting buffer for physically accurate 3D day/twilight/night shading
    this._shadeSize = 96;
    this._shadeCanvas = document.createElement('canvas');
    this._shadeCanvas.width = this._shadeSize;
    this._shadeCanvas.height = this._shadeSize;
    this._shadeCtx = this._shadeCanvas.getContext('2d');
    this._shadeImg = this._shadeCtx.createImageData(this._shadeSize, this._shadeSize);

    this._bindEvents();
    this._resize();
    this._loop(0);
  }

  async _loadWorldGeoJson() {
    try {
      const res = await fetch('/data/world.geojson');
      if (!res.ok) return;
      const geo = await res.json();
      const rings = [];
      const labels = [];

      const pushRing = (coords) => {
        if (!Array.isArray(coords) || coords.length < 3) return null;
        const pts = [];
        let sumX = 0, sumY = 0, sumZ = 0;
        let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
        for (const [lon, lat] of coords) {
          const phi = lat * DEG;
          const lam = lon * DEG;
          const cosPhi = Math.cos(phi);
          const sinPhi = Math.sin(phi);
          pts.push({ sinPhi, cosPhi, lam });
          sumX += cosPhi * Math.cos(lam);
          sumY += cosPhi * Math.sin(lam);
          sumZ += sinPhi;
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
        const n = pts.length;
        const cx = sumX / n, cy = sumY / n, cz = sumZ / n;
        const len = Math.hypot(cx, cy, cz) || 1;
        const ringObj = { pts, cx: cx / len, cy: cy / len, cz: cz / len };
        rings.push(ringObj);
        return {
          lat: Math.asin(ringObj.cz) * RAD,
          lon: Math.atan2(ringObj.cy, ringObj.cx) * RAD,
          span: (maxLon - minLon) * (maxLat - minLat)
        };
      };

      for (const feature of geo.features || []) {
        const g = feature.geometry;
        if (!g) continue;
        let bestRing = null;
        const considerRing = (meta) => {
          if (meta && (!bestRing || meta.span > bestRing.span)) bestRing = meta;
        };
        if (g.type === 'Polygon') {
          for (const ring of g.coordinates) considerRing(pushRing(ring));
        } else if (g.type === 'MultiPolygon') {
          for (const poly of g.coordinates) {
            for (const ring of poly) considerRing(pushRing(ring));
          }
        }
        const name = feature.properties?.name;
        if (name && bestRing && name !== 'Antarctica') {
          labels.push({
            name: name.toUpperCase(),
            lat: bestRing.lat,
            lon: bestRing.lon,
            span: bestRing.span
          });
        }
      }
      labels.sort((a, b) => b.span - a.span);
      this.countryRings = rings;
      this.countryLabels = labels;
    } catch (err) {
      console.warn('Using fallback world outlines:', err);
    }
  }

  _normalizeLon(lon) {
    return ((((lon + 180) % 360) + 360) % 360) - 180;
  }

  findNearestWaypoint(px, py, maxDistPx = 24) {
    let best = null;

    const consider = (type, data, lat, lon, bonusRadius = 0) => {
      const p = this.project(lat, lon);
      if (!p.visible) return;
      const dist = Math.hypot(p.x - px, p.y - py);
      if (dist <= maxDistPx + bonusRadius && (!best || dist < best.dist)) {
        best = { type, data, lat, lon, dist };
      }
    };

    if (this.layers.iss && this.iss) {
      consider('iss', this.iss, this.iss.lat, this.iss.lon, 6);
    }

    if (this.layers.quakes) {
      for (const q of this.quakes) {
        if (q.mag < this.minMag) continue;
        consider('quake', q, q.lat, q.lon, Math.min(8, q.mag));
      }
    }

    if (this.layers.hubs) {
      for (const hub of MAJOR_HUBS) {
        consider('hub', hub, hub.lat, hub.lon, 4);
      }
    }

    return best;
  }

  _endDrag(clientX, clientY, isClickCandidate = false) {
    if (!this.dragging) return;
    const wasClick = !this.dragMoved && isClickCandidate;
    this.dragging = false;

    if (wasClick && typeof clientX === 'number') {
      const rect = this.canvas.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;

      const nearest = this.findNearestWaypoint(localX, localY, 24);
      if (nearest && this.onWaypointSelect) {
        this.selectedWaypoint = nearest;
        this.probePin = null;
        this.onWaypointSelect(nearest);
        return;
      }

      if (this.onProbeClick) {
        const coords = this.unproject(localX, localY);
        if (coords) {
          this.selectedWaypoint = null;
          this.probePin = { lat: coords.lat, lon: coords.lon, createdAt: performance.now() };
          this.onProbeClick(coords.lat, coords.lon);
        }
      }
    }
  }

  _startDrag(clientX, clientY) {
    this.dragging = true;
    this.dragMoved = false;
    this.targetLon = undefined;
    this.targetLat = undefined;
    this.lastX = clientX;
    this.lastY = clientY;
    this.velLon = 0;
    this.velLat = 0;
  }

  _moveDrag(clientX, clientY) {
    if (!this.dragging) return;
    const dx = clientX - this.lastX;
    const dy = clientY - this.lastY;
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      this.dragMoved = true;
    }

    const sensitivity = 0.30 / this.zoom;
    this.rotLon = this._normalizeLon(this.rotLon - dx * sensitivity);
    this.rotLat = Math.max(-80, Math.min(80, this.rotLat + dy * sensitivity));
    this.velLon = -dx * sensitivity * 0.32;
    this.velLat = dy * sensitivity * 0.32;

    this.lastX = clientX;
    this.lastY = clientY;
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());
    window.addEventListener('blur', () => this._endDrag());
    this.canvas.addEventListener('dragstart', (e) => e.preventDefault());

    // Mouse events (rock-solid across Windows mice and precision touchpads)
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this._startDrag(e.clientX, e.clientY);
    });

    window.addEventListener('mousemove', (e) => {
      if (this.dragging) {
        this._moveDrag(e.clientX, e.clientY);
        return;
      }
      if (e.target === this.canvas) {
        const rect = this.canvas.getBoundingClientRect();
        const near = this.findNearestWaypoint(e.clientX - rect.left, e.clientY - rect.top, 24);
        this.canvas.style.cursor = near ? 'pointer' : 'grab';
      }
    });

    window.addEventListener('mouseup', (e) => {
      this._endDrag(e.clientX, e.clientY, true);
    });

    // Touch events (for touchscreens)
    this.canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      e.preventDefault();
      this._startDrag(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      if (!this.dragging || e.touches.length !== 1) return;
      this._moveDrag(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });

    window.addEventListener('touchend', (e) => {
      const t = e.changedTouches?.[0];
      this._endDrag(t?.clientX, t?.clientY, true);
    });
    window.addEventListener('touchcancel', () => this._endDrag());

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.90 : 1.11;
      this.zoom = Math.max(0.55, Math.min(5.5, this.zoom * factor));
    }, { passive: false });
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.floor(rect.width * dpr);
    this.canvas.height = Math.floor(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  getCenterAndRadius() {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const radius = Math.min(this.width, this.height) * 0.40 * this.zoom;
    return { cx, cy, radius };
  }

  focusOn(lat, lon) {
    this.autoRotate = false;
    this.targetLat = Math.max(-80, Math.min(80, lat));
    this.targetLon = lon;
  }

  project(lat, lon) {
    const { cx, cy, radius } = this.getCenterAndRadius();
    const phi = lat * DEG;
    const lam = lon * DEG;
    const phi0 = this.rotLat * DEG;
    const lam0 = this.rotLon * DEG;

    const dLam = lam - lam0;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);

    const z = sinPhi0 * sinPhi + cosPhi0 * cosPhi * Math.cos(dLam);
    const x = cx + radius * cosPhi * Math.sin(dLam);
    const y = cy - radius * (cosPhi0 * sinPhi - sinPhi0 * cosPhi * Math.cos(dLam));
    return { x, y, z, visible: z >= 0 };
  }

  unproject(px, py) {
    const { cx, cy, radius } = this.getCenterAndRadius();
    const x = (px - cx) / radius;
    const y = (cy - py) / radius;
    const rho = Math.hypot(x, y);
    if (rho > 1) return null;

    const c = Math.asin(rho);
    const sinC = Math.sin(c);
    const cosC = Math.cos(c);
    const phi0 = this.rotLat * DEG;
    const lam0 = this.rotLon * DEG;

    const phi = rho === 0
      ? phi0
      : Math.asin(cosC * Math.sin(phi0) + (y * sinC * Math.cos(phi0)) / rho);
    const lam = lam0 + Math.atan2(
      x * sinC,
      rho * Math.cos(phi0) * cosC - y * Math.sin(phi0) * sinC
    );

    let lon = lam * RAD;
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    return {
      lat: Number((phi * RAD).toFixed(3)),
      lon: Number(lon.toFixed(3))
    };
  }

  getSubsolarPoint() {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
    const dayOfYear = (now - start) / 86_400_000;
    const decl = -23.44 * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));
    const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
    const subLon = (12 - utcHours) * 15;
    return { lat: decl, lon: subLon };
  }

  _drawStars(ctx, t) {
    for (const s of this.stars) {
      const twinkle = 0.68 + 0.32 * Math.sin(t * 0.0014 + s.x * 45);
      ctx.fillStyle = `rgba(${s.hue}, ${(s.a * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * this.width, s.y * this.height, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawGlobeSphere(ctx, cx, cy, r) {
    // Deep outer atmospheric Fresnel bloom
    const halo = ctx.createRadialGradient(cx, cy, r * 0.90, cx, cy, r * 1.28);
    halo.addColorStop(0, 'rgba(34, 211, 238, 0.30)');
    halo.addColorStop(0.35, 'rgba(14, 165, 233, 0.14)');
    halo.addColorStop(0.7, 'rgba(56, 189, 248, 0.04)');
    halo.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2);
    ctx.fill();

    // Rich deep-ocean 3D sphere shading
    const ocean = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.32, r * 0.06, cx, cy, r);
    ocean.addColorStop(0, '#12345c');
    ocean.addColorStop(0.45, '#091f3b');
    ocean.addColorStop(0.82, '#051124');
    ocean.addColorStop(1, '#020712');
    ctx.fillStyle = ocean;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawAtmosphereRim(ctx, cx, cy, r) {
    // Inner luminous atmospheric limb highlight
    const rim = ctx.createRadialGradient(cx, cy, r * 0.80, cx, cy, r);
    rim.addColorStop(0, 'rgba(34, 211, 238, 0)');
    rim.addColorStop(0.75, 'rgba(34, 211, 238, 0.06)');
    rim.addColorStop(0.95, 'rgba(56, 224, 245, 0.28)');
    rim.addColorStop(1, 'rgba(125, 249, 255, 0.55)');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(56, 224, 245, 0.48)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  _drawGraticule(ctx) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)';
    ctx.lineWidth = 0.8;

    for (let lat = -60; lat <= 60; lat += 30) {
      if (lat === 0) continue; // Drawn distinctly below as the Equator
      ctx.beginPath();
      let penDown = false;
      for (let lon = -180; lon <= 180; lon += 4) {
        const p = this.project(lat, lon);
        if (p.visible) {
          if (!penDown) { ctx.moveTo(p.x, p.y); penDown = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          penDown = false;
        }
      }
      ctx.stroke();
    }

    for (let lon = -180; lon < 180; lon += 30) {
      ctx.beginPath();
      let penDown = false;
      for (let lat = -85; lat <= 85; lat += 4) {
        const p = this.project(lat, lon);
        if (p.visible) {
          if (!penDown) { ctx.moveTo(p.x, p.y); penDown = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          penDown = false;
        }
      }
      ctx.stroke();
    }

    // Distinct glowing Equator line (0° latitude)
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 224, 245, 0.45)';
    ctx.lineWidth = 1.35;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    let eqDown = false;
    for (let lon = -180; lon <= 180; lon += 2) {
      const p = this.project(0, lon);
      if (p.visible) {
        if (!eqDown) { ctx.moveTo(p.x, p.y); eqDown = true; }
        else ctx.lineTo(p.x, p.y);
      } else {
        eqDown = false;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _canPlaceLabel(x, y, w, h) {
    const padX = 8;
    const padY = 5;
    const x1 = x - padX;
    const y1 = y - padY;
    const x2 = x + w + padX;
    const y2 = y + h + padY;
    for (const b of this._labelBoxes) {
      if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) {
        return false;
      }
    }
    this._labelBoxes.push({ x1, y1, x2, y2 });
    return true;
  }

  _drawCountryLabels(ctx) {
    if (this.zoom < 1.22 || !this.countryLabels.length) return;
    const zoomAlpha = Math.min(1, (this.zoom - 1.22) / 0.45);
    ctx.save();
    ctx.font = '600 9.5px Consolas, monospace';
    ctx.textAlign = 'center';

    for (const c of this.countryLabels) {
      // Only show smaller countries once zoomed in enough for their footprint
      if (c.span * this.zoom * this.zoom < 14) continue;

      const p = this.project(c.lat, c.lon);
      if (!p.visible || p.z < 0.28) continue;

      const w = ctx.measureText(c.name).width;
      const h = 11;
      if (!this._canPlaceLabel(p.x - w / 2, p.y - h, w, h)) continue;

      const alpha = zoomAlpha * Math.min(1, p.z * 1.1) * 0.80;
      ctx.fillStyle = `rgba(3, 10, 24, ${(alpha * 0.7).toFixed(2)})`;
      ctx.fillText(c.name, p.x + 1, p.y + 1);
      ctx.fillStyle = `rgba(224, 247, 255, ${alpha.toFixed(2)})`;
      ctx.fillText(c.name, p.x, p.y);
    }
    ctx.restore();
  }

  _getSunUnitVector(sun) {
    const phi = sun.lat * DEG;
    const lam = sun.lon * DEG;
    const cosPhi = Math.cos(phi);
    return {
      x: cosPhi * Math.cos(lam),
      y: cosPhi * Math.sin(lam),
      z: Math.sin(phi)
    };
  }

  _drawLandmasses(ctx, cx, cy, radius) {
    const sun = this.getSubsolarPoint();
    const sunVec = this._getSunUnitVector(sun);
    const useDayNight = this.layers.terminator;

    ctx.lineWidth = 0.85;

    if (this.countryRings && this.countryRings.length) {
      const phi0 = this.rotLat * DEG;
      const lam0 = this.rotLon * DEG;
      const cosPhi0 = Math.cos(phi0);
      const sinPhi0 = Math.sin(phi0);
      const vx = cosPhi0 * Math.cos(lam0);
      const vy = cosPhi0 * Math.sin(lam0);
      const vz = sinPhi0;

      for (const ring of this.countryRings) {
        // Fast backface cull for rings completely on the far hemisphere
        if (ring.cx * vx + ring.cy * vy + ring.cz * vz < -0.45) continue;

        let anyVisible = false;
        const pts = ring.pts;
        const projected = new Array(pts.length);

        for (let i = 0; i < pts.length; i++) {
          const pt = pts[i];
          const dLam = pt.lam - lam0;
          const cosDLam = Math.cos(dLam);
          const z = sinPhi0 * pt.sinPhi + cosPhi0 * pt.cosPhi * cosDLam;
          let rx = pt.cosPhi * Math.sin(dLam);
          let ry = -(cosPhi0 * pt.sinPhi - sinPhi0 * pt.cosPhi * cosDLam);

          if (z >= 0) {
            anyVisible = true;
          } else {
            // Smoothly clamp backside vertices onto the circular horizon rim
            const dist = Math.hypot(rx, ry) || 1;
            rx /= dist;
            ry /= dist;
          }
          projected[i] = [cx + radius * rx, cy + radius * ry];
        }

        if (!anyVisible) continue;

        if (useDayNight) {
          const sunDot = ring.cx * sunVec.x + ring.cy * sunVec.y + ring.cz * sunVec.z;
          if (sunDot > 0.08) {
            // Vibrant sunlit emerald-teal day landmass
            ctx.fillStyle = 'rgba(34, 148, 142, 0.90)';
            ctx.strokeStyle = 'rgba(110, 245, 240, 0.62)';
          } else if (sunDot >= -0.12) {
            // Warm golden-amber twilight landmass
            ctx.fillStyle = 'rgba(108, 86, 68, 0.88)';
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
          } else {
            // Deep midnight indigo night landmass
            ctx.fillStyle = 'rgba(14, 22, 54, 0.94)';
            ctx.strokeStyle = 'rgba(99, 102, 241, 0.34)';
          }
        } else {
          ctx.fillStyle = 'rgba(24, 84, 114, 0.88)';
          ctx.strokeStyle = 'rgba(72, 224, 248, 0.48)';
        }

        ctx.beginPath();
        ctx.moveTo(projected[0][0], projected[0][1]);
        for (let i = 1; i < projected.length; i++) {
          ctx.lineTo(projected[i][0], projected[i][1]);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      return;
    }

    // Brief fallback while GeoJSON loads
    ctx.fillStyle = 'rgba(24, 84, 114, 0.85)';
    ctx.strokeStyle = 'rgba(72, 224, 248, 0.50)';
    for (const poly of WORLD_LANDMASSES) {
      ctx.beginPath();
      let penDown = false;
      let anyVisible = false;
      for (let i = 0; i < poly.length; i++) {
        const [lon, lat] = poly[i];
        const p = this.project(lat, lon);
        if (p.visible) {
          anyVisible = true;
          if (!penDown) { ctx.moveTo(p.x, p.y); penDown = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          penDown = false;
        }
      }
      if (anyVisible) {
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  _isNight(lat, lon, sun) {
    const p1 = lat * DEG, p2 = sun.lat * DEG;
    const dL = (lon - sun.lon) * DEG;
    const cosZ = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dL);
    return cosZ < 0;
  }

  _drawTerminator(ctx, cx, cy, radius) {
    if (!this.layers.terminator) return;
    const sun = this.getSubsolarPoint();
    const sunLat = sun.lat * DEG;
    const sunLon = sun.lon * DEG;

    // Rotate Sun vector into camera space (u = right, v = up, w = toward viewer)
    const phi0 = this.rotLat * DEG;
    const lam0 = this.rotLon * DEG;
    const dLam = sunLon - lam0;
    const cosSunLat = Math.cos(sunLat);
    const sinSunLat = Math.sin(sunLat);
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);

    const sU = cosSunLat * Math.sin(dLam);
    const sV = cosPhi0 * sinSunLat - sinPhi0 * cosSunLat * Math.cos(dLam);
    const sW = sinPhi0 * sinSunLat + cosPhi0 * cosSunLat * Math.cos(dLam);

    // Render smooth 3D spherical Day / Golden Twilight / Midnight Night overlay
    const N = this._shadeSize;
    const data = this._shadeImg.data;
    const invHalf = 2 / (N - 1);

    for (let py = 0; py < N; py++) {
      const v = 1 - py * invHalf; // +1 at top, -1 at bottom
      for (let px = 0; px < N; px++) {
        const u = px * invHalf - 1;
        const r2 = u * u + v * v;
        const idx = (py * N + px) * 4;
        if (r2 > 1) {
          data[idx + 3] = 0;
          continue;
        }
        const w = Math.sqrt(1 - r2);
        const dot = u * sU + v * sV + w * sW;

        if (dot > 0.12) {
          // Warm sunlit day zone tint + subtle solar specular sheen
          const dayStrength = Math.min(1, (dot - 0.12) / 0.88);
          data[idx] = 56;
          data[idx + 1] = 216;
          data[idx + 2] = 248;
          data[idx + 3] = Math.round(18 + dayStrength * 44);
        } else if (dot >= -0.12) {
          // Glowing golden-orange sunrise/sunset twilight belt
          const tBand = 1 - Math.abs(dot) / 0.12;
          data[idx] = 251;
          data[idx + 1] = 146;
          data[idx + 2] = 60;
          data[idx + 3] = Math.round(tBand * 92);
        } else {
          // Deep midnight indigo night hemisphere
          const nightStrength = Math.min(1, (-dot - 0.12) / 0.45);
          data[idx] = 4;
          data[idx + 1] = 7;
          data[idx + 2] = 28;
          data[idx + 3] = Math.round(55 + nightStrength * 125);
        }
      }
    }

    this._shadeCtx.putImageData(this._shadeImg, 0, 0);
    ctx.drawImage(this._shadeCanvas, cx - radius, cy - radius, radius * 2, radius * 2);

    // Crisp golden twilight terminator line
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    let penDown = false;

    for (let lon = -180; lon <= 180; lon += 2) {
      const lam = lon * DEG;
      const lat = Math.atan(-Math.cos(lam - sunLon) / (Math.tan(sunLat) || 0.0001)) * RAD;
      const p = this.project(lat, lon);
      if (p.visible) {
        if (!penDown) { ctx.moveTo(p.x, p.y); penDown = true; }
        else ctx.lineTo(p.x, p.y);
      } else {
        penDown = false;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _drawHubs(ctx) {
    if (!this.layers.hubs) return;
    const sun = this.getSubsolarPoint();
    ctx.font = '10px Consolas, monospace';

    for (const hub of MAJOR_HUBS) {
      const p = this.project(hub.lat, hub.lon);
      if (!p.visible) continue;
      const night = this._isNight(hub.lat, hub.lon, sun);
      const alpha = Math.min(1, 0.35 + p.z * 0.85);

      // Warm gold city glow on the night side, crisp cyan dot on the day side
      if (night) {
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.28 * alpha).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = night
        ? `rgba(253, 224, 71, ${alpha.toFixed(2)})`
        : `rgba(125, 249, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
      ctx.fill();

      // Prevent overlapping city text labels with other cities or country names
      const lx = p.x + 6;
      const ly = p.y + 3;
      const lw = ctx.measureText(hub.name).width;
      if (this._canPlaceLabel(lx, ly - 10, lw, 11)) {
        ctx.fillStyle = night
          ? `rgba(254, 240, 138, ${(0.76 * alpha).toFixed(2)})`
          : `rgba(186, 230, 253, ${(0.72 * alpha).toFixed(2)})`;
        ctx.fillText(hub.name, lx, ly);
      }
    }
  }

  _drawQuakes(ctx, t) {
    if (!this.layers.quakes) return;
    for (const q of this.quakes) {
      if (q.mag < this.minMag) continue;
      const p = this.project(q.lat, q.lon);
      if (!p.visible) continue;

      const isHigh = q.mag >= 4.5;
      const isMid = q.mag >= 2.5;
      const baseColor = isHigh ? '255, 51, 102' : isMid ? '245, 158, 11' : '34, 211, 238';
      const coreR = Math.max(2.2, q.mag * 1.15);

      // Expanding seismic shockwave ripple (always non-negative radius)
      const phase = (((t * 0.0009 + Math.abs(q.lat) * 0.13) % 1) + 1) % 1;
      const rippleR = Math.max(0.5, coreR + phase * (isHigh ? 24 : 13));
      ctx.strokeStyle = `rgba(${baseColor}, ${((1 - phase) * 0.75).toFixed(2)})`;
      ctx.lineWidth = isHigh ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rippleR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(${baseColor}, 0.92)`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, coreR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawIss(ctx, t) {
    if (!this.layers.iss || !this.iss) return;

    // Temporary fading comet-like orbital trail (dissolves smoothly over 90s)
    const trail = this.iss.trail || [];
    if (trail.length > 1) {
      const nowMs = Date.now();
      const maxAgeMs = 90_000;
      ctx.lineCap = 'round';

      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1];
        const b = trail[i];
        // Skip wraparound jump across ±180° longitude
        if (Math.abs(b.lon - a.lon) > 180) continue;

        const ageFactor = Math.max(0, 1 - (nowMs - b.t) / maxAgeMs);
        const tailFactor = i / (trail.length - 1);
        const alpha = ageFactor * tailFactor * 0.85;
        if (alpha <= 0.02) continue;

        const p1 = this.project(a.lat, a.lon);
        const p2 = this.project(b.lat, b.lon);
        if (!p1.visible || !p2.visible) continue;

        ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 0.7 + tailFactor * 2.1;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }

    const pos = this.project(this.iss.lat, this.iss.lon);
    if (!pos.visible) return;

    // Target lock reticle
    const spin = t * 0.002;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(spin);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 0.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 12, Math.PI, Math.PI * 1.65);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText(`ISS ${this.iss.altitudeKm}km`, pos.x + 16, pos.y - 4);
  }

  _drawSelectedWaypoint(ctx, t) {
    if (!this.selectedWaypoint) return;
    const wp = this.selectedWaypoint;
    const lat = wp.type === 'iss' && this.iss ? this.iss.lat : wp.lat;
    const lon = wp.type === 'iss' && this.iss ? this.iss.lon : wp.lon;
    const p = this.project(lat, lon);
    if (!p.visible) return;

    const pulse = 13 + Math.sin(t * 0.008) * 3;
    const color = wp.type === 'quake' ? '#f59e0b' : wp.type === 'iss' ? '#22d3ee' : '#34d399';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshair ticks
    ctx.beginPath();
    ctx.moveTo(p.x - pulse - 5, p.y); ctx.lineTo(p.x - pulse + 3, p.y);
    ctx.moveTo(p.x + pulse - 3, p.y); ctx.lineTo(p.x + pulse + 5, p.y);
    ctx.moveTo(p.x, p.y - pulse - 5); ctx.lineTo(p.x, p.y - pulse + 3);
    ctx.moveTo(p.x, p.y + pulse - 3); ctx.lineTo(p.x, p.y + pulse + 5);
    ctx.stroke();
    ctx.restore();
  }

  _drawProbePin(ctx, t) {
    if (!this.probePin) return;
    const p = this.project(this.probePin.lat, this.probePin.lon);
    if (!p.visible) return;
    const pulse = 8 + Math.sin(t * 0.006) * 3;
    ctx.strokeStyle = '#a78bfa';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#c4b5fd';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();

    if (this.probePin.label) {
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillStyle = '#ddd6fe';
      ctx.fillText(this.probePin.label, p.x + 12, p.y + 3);
    }
  }

  _loop(t) {
    requestAnimationFrame((nextT) => this._loop(nextT));
    const ctx = this.ctx;
    if (!this.width || !this.height) return;
    ctx.clearRect(0, 0, this.width, this.height);

    // Smooth camera focus or gentle auto-spin
    if (typeof this.targetLon === 'number') {
      let dLon = this._normalizeLon(this.targetLon - this.rotLon);
      const dLat = this.targetLat - this.rotLat;
      this.rotLon = this._normalizeLon(this.rotLon + dLon * 0.09);
      this.rotLat += dLat * 0.09;
      if (Math.abs(dLon) < 0.25 && Math.abs(dLat) < 0.25) {
        this.targetLon = undefined;
        this.targetLat = undefined;
      }
    } else if (!this.dragging) {
      if (Math.abs(this.velLon) > 0.01 || Math.abs(this.velLat) > 0.01) {
        this.rotLon = this._normalizeLon(this.rotLon + this.velLon);
        this.rotLat = Math.max(-80, Math.min(80, this.rotLat + this.velLat));
        this.velLon *= 0.92;
        this.velLat *= 0.92;
      } else {
        this.velLon = 0;
        this.velLat = 0;
      }
      if (this.autoRotate) {
        this.rotLon = this._normalizeLon(this.rotLon + 0.07);
      }
    }

    const { cx, cy, radius } = this.getCenterAndRadius();

    this._drawStars(ctx, t);
    this._drawGlobeSphere(ctx, cx, cy, radius);

    // Clip layers to globe sphere
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    this._labelBoxes = [];
    this._drawGraticule(ctx);
    this._drawLandmasses(ctx, cx, cy, radius);
    this._drawTerminator(ctx, cx, cy, radius);
    this._drawHubs(ctx);
    this._drawCountryLabels(ctx);
    this._drawQuakes(ctx, t);
    this._drawIss(ctx, t);
    this._drawSelectedWaypoint(ctx, t);
    this._drawProbePin(ctx, t);
    this._drawAtmosphereRim(ctx, cx, cy, radius);

    ctx.restore();
  }
}
