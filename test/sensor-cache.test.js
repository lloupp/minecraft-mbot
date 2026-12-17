const test = require('node:test')
const assert = require('node:assert/strict')

const { SensorCache } = require('../lib/sensor-cache')

test('cache reutiliza o sensor até o TTL e recalcula depois', () => {
  let now = 1000
  let calls = 0
  const cache = new SensorCache({ ttlMs: 1500, now: () => now })
  const read = () => cache.read('water', () => { calls++; return calls % 2 === 1 })
  assert.equal(read(), true)
  assert.equal(read(), true)
  assert.equal(calls, 1)
  assert.equal(cache.stale('water'), false)

  now = 2000
  assert.equal(read(), true)
  assert.equal(calls, 1)

  now = 3000
  assert.equal(read(), false)
  assert.equal(calls, 2)
  assert.equal(cache.stale('water'), false)
})

test('clear força nova leitura', () => {
  const cache = new SensorCache({ ttlMs: 1000, now: () => 1000 })
  assert.equal(cache.read('x', () => 1), 1)
  cache.clear('x')
  assert.equal(cache.read('x', () => 2), 2)
})
