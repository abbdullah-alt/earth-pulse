/**
 * Lightweight in-memory TTL cache with stale fallback support.
 * Prevents hammering public real-world APIs while keeping the HUD responsive.
 */
export class TtlCache {
  constructor() {
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) return null;
    return entry.value;
  }

  getStale(key) {
    const entry = this.store.get(key);
    return entry ? entry.value : null;
  }

  set(key, value, ttlMs) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      updatedAt: Date.now()
    });
  }
}
