const test = require('node:test')
const assert = require('node:assert/strict')

const { runNetwork, normalizeInputs, activateDrives, ACTIONS } = require('../lib/brain-network')
const { Brain, decideBrain } = require('../lib/brain')

const context = (overrides = {}) => ({
  health: 20,
  food: 20,
  freeSlots: 20,
  base: { known: true, distance: 2 },
  night: false,
  workAvailable: true,
  workGoal: 'ferro',
  ...overrides
})

test('rede é determinística: mesma entrada, mesmos sinais, scores e ramo', () => {
  const input = context({ food: 12, hasFood: true, previousAction: 'eat' })
  assert.deepEqual(runNetwork(input), runNetwork(input))
})

test('camada sensorial normaliza fome, carga e proximidade da base', () => {
  const s = normalizeInputs(context({ food: 9, freeSlots: 0, base: { known: true, distance: 1 } }))
  assert.equal(s.hunger, 0.5)
  assert.equal(s.cargo, 1)
  assert.equal(s.cargoFull, true)
  assert.equal(s.atBase, true)
})

test('camada oculta ativa vários drives ao mesmo tempo', () => {
  const drives = activateDrives(normalizeInputs(context({
    food: 8, health: 12, night: true, bedNearby: true, ownerNearby: true
  })))
  assert.ok(drives.preserve > 0)
  assert.ok(drives.nourish > 0)
  assert.ok(drives.rest > 0)
  assert.ok(drives.social >= 0)
})

test('perigo inibe fortemente trabalho e exploração', () => {
  const calm = runNetwork(context({ ownerNearby: false }))
  const dangerous = runNetwork(context({ ownerNearby: false, threat: true }))
  assert.ok(dangerous.scores.work < calm.scores.work)
  assert.ok(dangerous.scores.wander < calm.scores.wander)
})

test('noite inibe progresso e exploração', () => {
  const day = runNetwork(context({ night: false, ownerNearby: false }))
  const night = runNetwork(context({ night: true, bedNearby: true, ownerNearby: false }))
  assert.ok(night.scores.work < day.scores.work)
  assert.equal(night.selected.action, 'sleep')
})

test('ações ramificam em subcaminhos concretos', () => {
  assert.equal(runNetwork(context({ underground: true })).branch, 'goal:ferro')
  const travel = runNetwork(context({ workAvailable: false, ownerNearby: false, underground: true, base: { known: true, distance: 40 }, freeSlots: 2, storageConfigured: true }))
  assert.equal(travel.selected.action, 'return_base')
  assert.equal(travel.branch, 'climb_then_travel')
  assert.ok(travel.path.includes('branch:climb_then_travel'))
})

test('histerese dá vantagem pequena à ação anterior sem dominar segurança', () => {
  const input = context({ workAvailable: false, ownerNearby: false })
  const first = runNetwork(input)
  const repeat = runNetwork({ ...input, previousAction: first.selected.action })
  assert.ok(repeat.scores[first.selected.action] > first.scores[first.selected.action])
  assert.equal(repeat.selected.action, first.selected.action)
})

test('inibição de estoque vence o bônus da rotina', () => {
  const blocked = runNetwork(context({
    freeSlots: 2,
    storageConfigured: true,
    storageBlocked: true,
    base: { known: true, distance: 20 },
    routineDecision: { action: 'return_base', phase: 'dusk' }
  }))
  assert.equal(blocked.scores.return_base, 0)
  assert.notEqual(blocked.selected.action, 'return_base')
})

test('Brain sem random injetado é determinístico inclusive na pausa', () => {
  const brain = new Brain({ now: () => 1000 })
  const input = context({ food: 10, hasFood: true })
  const first = brain.decide(input)
  brain.current = null
  const second = brain.decide(input)
  assert.deepEqual(first, second)
  assert.equal(first.action, 'eat')
  assert.ok(first.branch)
  assert.ok(Array.isArray(first.path))
})

test('decideBrain sem random também é determinístico', () => {
  const input = context({ food: 10, hasFood: true })
  assert.deepEqual(decideBrain(input), decideBrain(input))
})

test('decisão explica scores, drives ativos e confiança', () => {
  const decision = decideBrain({ ...context({ food: 10, hasFood: true }), random: () => 0 })
  assert.ok(decision.scores.eat > decision.scores.work)
  assert.ok(decision.activeDrives.length > 0)
  assert.equal(decision.alternatives.length, 3)
  assert.ok(decision.confidence >= 0 && decision.confidence <= 1)
  assert.ok(ACTIONS.includes(decision.action))
})
