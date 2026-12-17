'use strict'

// Cache pequeno para sensores caros (blockAt/entidades). Evita varrer o mundo
// a cada tick do cérebro. O valor fica válido por ttlMs; depois é recalculado.
class SensorCache {
  constructor({ ttlMs = 1500, now = () => Date.now() } = {}) {
    this.ttlMs = ttlMs
    this.now = now
    this.values = new Map()
  }

  read(key, compute) {
    const current = this.values.get(key)
    if (current && current.at + this.ttlMs > this.now()) return current.value
    const value = compute()
    this.values.set(key, { value, at: this.now() })
    return value
  }

  clear(key = null) {
    if (key == null) this.values.clear()
    else this.values.delete(key)
  }

  stale(key) {
    const current = this.values.get(key)
    return !current || current.at + this.ttlMs <= this.now()
  }
}

module.exports = { SensorCache }
