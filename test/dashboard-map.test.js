const test = require('node:test')
const assert = require('node:assert/strict')
const { describeSwarmMap } = require('../lib/dashboard-snapshot')

test('mapa do enxame centra na base e lista só bots com posição', () => {
  const map = describeSwarmMap([
    { name: 'eduardo_bot', role: 'orquestrador', position: { x: -90, y: 64, z: -40 }, health: 20, task: null },
    { name: 'minerador_01', role: 'minerador', position: { x: -100, y: 20, z: -60 }, health: 18, task: { type: 'minerar' } },
    { name: 'fantasma', role: 'lenhador', position: null }
  ], { base: { x: -91, y: 63, z: -49 }, chest: { x: -92, y: 65, z: -48 } })

  assert.deepEqual(map.center, { x: -91, z: -49 })
  assert.equal(map.bots.length, 2)
  assert.equal(map.bots[1].task, 'minerar')
  assert.equal(map.chest.x, -92)
})

test('sem base nem baú, centro cai pro primeiro bot', () => {
  const map = describeSwarmMap([{ name: 'a', position: { x: 1, y: 2, z: 3 } }])
  assert.deepEqual(map.center, { x: 1, z: 3 })
  assert.equal(describeSwarmMap([]).center, null)
})
