/**
 * Pure Web Audio API sonification engine.
 * Synthesizes subtle sci-fi telemetry pings for ISS updates, weather probes,
 * and low-frequency seismic chimes scaled by earthquake magnitude.
 */
export class TelemetrySonar {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      this.playProbePing();
    }
    return this.enabled;
  }

  playTone(freq, durationSec = 0.25, type = 'sine', gainPeak = 0.08) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playQuakePulse(magnitude = 3.0) {
    // Deeper sub-bass for stronger earthquakes
    const freq = Math.max(75, 290 - magnitude * 32);
    const dur = Math.min(0.9, 0.25 + magnitude * 0.09);
    this.playTone(freq, dur, 'triangle', 0.11);
  }

  playIssPing() {
    this.playTone(880, 0.14, 'sine', 0.045);
  }

  playProbePing() {
    this.playTone(520, 0.12, 'sine', 0.06);
    setTimeout(() => this.playTone(780, 0.18, 'sine', 0.05), 80);
  }
}
