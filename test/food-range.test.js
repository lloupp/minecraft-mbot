const test = require('node:test')
const assert = require('node:assert/strict')
const { Vec3 } = require('vec3')
const food = require('../lib/food')

function botWithCows(positions) {
  const entities = {}
  positions.forEach((p, i) => { entities[i + 1] = { id: i + 1, name: 'cow', isValid: true, position: new Vec3(...p) } })
  return {
    food: 20,
    entity: { position: new Vec3(0, 64, 0) },
    entities,
    registry: { blocksByName: {} },
    findBlock: () => null,
    nearestEntity(fn) {
      return Object.values(this.entities).filter(fn)
        .sort((a, b) => a.position.distanceTo(this.entity.position) - b.position.distanceTo(this.entity.position))[0] || null
    }
  }
}

test('raio padrão (48bl) não alcança vaca distante; busca larga (128bl) alcança', () => {
  const bot = botWithCows([[60, 64, 0], [70, 64, 10], [90, 64, -5]])
  assert.equal(food.findFoodSource(bot), null)
  const wide = food.findFoodSource(bot, { range: 128 })
  assert.equal(wide?.kind, 'animal')
  assert.equal(wide?.entity?.name, 'cow')
})

test('keepAlive padrão poupa as últimas 2; keepAlive=1 caça a terceira', () => {
  const bot = botWithCows([[10, 64, 0], [12, 64, 0]])
  assert.equal(food.findFoodSource(bot), null)
  assert.equal(food.findFoodSource(bot, { keepAlive: 1 })?.entity?.name, 'cow')
})
