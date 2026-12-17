const test = require('node:test')
const assert = require('node:assert/strict')

const { buildGoals } = require('../lib/autonomy')

function botWith(items = []) {
  const itemsByName = {}
  const blocksByName = {}
  for (const [name, type, count] of items) {
    itemsByName[name] = { id: type, name }
    blocksByName[name] = { id: type, name }
  }
  return {
    registry: { itemsByName, blocksByName },
    inventory: { items: () => items.map(([name, type, count]) => ({ name, type, count })) },
    entity: { position: { x: 0, y: 64, z: 0 } },
    time: { isDay: true },
    blockAt: () => null
  }
}

test('meta de madeira só termina com troncos/tábuas suficientes', () => {
  assert.equal(buildGoals(botWith()).find((goal) => goal.name === 'madeira').done(), false)

  const logs = botWith([['oak_log', 1, 8]])
  assert.equal(buildGoals(logs).find((goal) => goal.name === 'madeira').done(), true)

  const planks = botWith([['oak_planks', 2, 16]])
  assert.equal(buildGoals(planks).find((goal) => goal.name === 'madeira').done(), true)
})

test('meta de madeira existe na progressão e aceita outras madeiras', () => {
  const goals = buildGoals(botWith([['birch_log', 3, 4], ['spruce_log', 4, 4]]))
  const wood = goals.find((goal) => goal.name === 'madeira')
  assert.ok(wood)
  assert.equal(wood.done(), true)
  assert.ok(goals.indexOf(wood) < goals.findIndex((goal) => goal.name === 'ferro'))
})
