const test = require('node:test')
const assert = require('node:assert/strict')
const {
  leashRadiusFor, movementProfileFor, clampToLeash, horizontalDistance,
  stashCategory, categorizeStock, bestArmorBySlot
} = require('../lib/swarm-roles')

test('coleiras por papel (Jesse): scout longe, fazendeiro perto, orquestrador sem limite', () => {
  assert.equal(leashRadiusFor('explorador'), 500)
  assert.equal(leashRadiusFor('minerador'), 250)
  assert.equal(leashRadiusFor('fazendeiro'), 100)
  assert.equal(leashRadiusFor('guarda'), 300)
  assert.equal(leashRadiusFor('orquestrador'), 0)
  assert.equal(leashRadiusFor('papel-inexistente'), 200)
})

test('perfil de movimento vem do papel', () => {
  assert.equal(movementProfileFor('minerador'), 'tunnel')
  assert.equal(movementProfileFor('construtor'), 'bridge')
  assert.equal(movementProfileFor('artesao'), 'surface')
})

test('clampToLeash puxa pra dentro do raio e não mexe em quem já está dentro', () => {
  const anchor = { x: 0, y: 64, z: 0 }
  assert.deepEqual(clampToLeash({ x: 30, y: 64, z: 40 }, anchor, 100), { x: 30, y: 64, z: 40 })
  const clamped = clampToLeash({ x: 300, y: 64, z: 400 }, anchor, 100)
  assert.ok(Math.abs(horizontalDistance(clamped, anchor) - 100) < 0.001)
  assert.deepEqual(clampToLeash({ x: 9, y: 1, z: 9 }, anchor, 0), { x: 9, y: 1, z: 9 })
})

test('baú categoriza por tipo de item', () => {
  assert.equal(stashCategory('bread'), 'food')
  assert.equal(stashCategory('cooked_beef'), 'food')
  assert.equal(stashCategory('oak_log'), 'wood')
  assert.equal(stashCategory('oak_planks'), 'wood')
  assert.equal(stashCategory('coal'), 'fuel')
  assert.equal(stashCategory('raw_iron'), 'iron')
  assert.equal(stashCategory('iron_pickaxe'), 'tools')
  assert.equal(stashCategory('cobblestone'), 'building')
  assert.equal(stashCategory('diamond'), 'other')
  assert.deepEqual(
    categorizeStock({ bread: 3, oak_log: 2, coal: 5, iron_ingot: 4, stone_pickaxe: 1, dirt: 7, apple: 2 }),
    { food: 5, wood: 2, fuel: 5, iron: 4, building: 7, tools: 1, other: 0 }
  )
})

test('melhor armadura por slot: diamante ganha de ferro, que ganha de couro', () => {
  assert.deepEqual(
    bestArmorBySlot(['leather_helmet', 'iron_helmet', 'diamond_chestplate', 'iron_leggings', 'leather_boots', 'stick']),
    { head: 'iron_helmet', torso: 'diamond_chestplate', legs: 'iron_leggings', feet: 'leather_boots' }
  )
  assert.deepEqual(bestArmorBySlot([]), {})
})
