const test = require('node:test')
const assert = require('node:assert/strict')

const { Brain, decideBrain, nudgeAfter, ACTION_BACKOFF } = require('../lib/brain')

const decide = (overrides = {}) => decideBrain({ random: () => 0, ...overrides })

test('segurança física vence qualquer plano', () => {
  assert.equal(decide({ health: 0, workAvailable: true }).action, 'wait')
  assert.equal(decide({ inDanger: true, food: 5, hasFood: true }).action, 'escape_danger')
  assert.equal(decide({ threat: true, workAvailable: true }).action, 'yield_reflex')
})

test('água ou subsolo sem meta pedem resgate antes de estoque/rotina', () => {
  const water = decide({ inWater: true, night: true, workAvailable: true })
  assert.equal(water.action, 'rescue')
  assert.match(water.reason, /água/)

  const cooling = decide({ inWater: true, rescueBlocked: true, workAvailable: true })
  assert.equal(cooling.action, 'wait')

  const cave = decide({ underground: true, botY: 12, baseY: 62, base: { known: true, distance: 54 }, workAvailable: false })
  assert.equal(cave.action, 'rescue')
  assert.match(cave.reason, /subsolo/)
})

test('comer e buscar comida vêm antes do trabalho', () => {
  assert.equal(decide({ food: 10, hasFood: true, workAvailable: true }).action, 'eat')
  assert.equal(decide({ food: 10, foodSourceNearby: true, workAvailable: true }).action, 'seek_food')
})

test('noite escolhe cama ou abrigo', () => {
  assert.equal(decide({ night: true, bedNearby: true, workAvailable: true }).action, 'sleep')
  assert.equal(decide({ night: true, bedNearby: false, workAvailable: true }).action, 'shelter')
})

test('mochila cheia usa estoque só quando ele não está bloqueado', () => {
  const base = { known: true, distance: 20 }
  const far = decide({ freeSlots: 2, storageConfigured: true, base, workAvailable: true })
  assert.equal(far.action, 'return_base')

  const near = decide({ freeSlots: 2, storageConfigured: true, base: { known: true, distance: 2 } })
  assert.equal(near.action, 'deposit')

  const blocked = decide({ freeSlots: 2, storageConfigured: true, base, storageBlocked: true, workAvailable: true })
  assert.equal(blocked.action, 'work')
})

test('rotina diária é a agenda padrão do cérebro', () => {
  const decision = decide({
    base: { known: true, distance: 2 },
    routineDecision: { action: 'cook', reason: 'cozinhar', phase: 'dusk', phaseLabel: 'anoitecer' }
  })
  assert.equal(decision.action, 'cook')
  assert.equal(decision.source, 'routine')
  assert.equal(decision.phase, 'dusk')
})

test('descanso do fim do dia não é substituído por trabalho', () => {
  const decision = decide({
    workAvailable: true,
    routineDecision: { action: 'wait', reason: 'fim do dia; descansar na base', phase: 'dusk', phaseLabel: 'anoitecer' }
  })
  assert.equal(decision.action, 'wait')
  assert.equal(decision.source, 'routine')
})

test('sem rotina, progresso vem antes de companhia e exploração', () => {
  assert.equal(decide({ workAvailable: true, ownerNearby: true }).action, 'work')
  assert.equal(decide({ workAvailable: false, ownerNearby: true }).action, 'follow_owner')
  assert.equal(decide({ workAvailable: false, ownerNearby: false }).action, 'wander')
})

test('Brain registra falhas e aplica backoff crescente', () => {
  let now = 1000
  const brain = new Brain({ now: () => now })
  brain.decide({ inWater: true })
  assert.equal(brain.current.action, 'rescue')

  const first = brain.failed('rescue', new Error('sem apoio'))
  assert.equal(first.count, 1)
  assert.equal(first.blockedUntil, 1000 + ACTION_BACKOFF.rescue)

  now = 2000
  brain.decide({ inWater: true, night: true })
  assert.notEqual(brain.current.action, 'rescue', 'resgate bloqueado não se repete')

  const second = brain.failed('rescue')
  assert.equal(second.count, 2)
  assert.equal(second.blockedUntil, 2000 + ACTION_BACKOFF.rescue * 2)

  brain.succeeded('rescue')
  assert.equal(brain.blocked('rescue'), false)
  assert.equal(brain.status().completed, 1)
})

test('Brain respeita bloqueio de estoque vindo da rotina', () => {
  const brain = new Brain({ now: () => 1000 })
  const decision = brain.decide({
    freeSlots: 2,
    storageConfigured: true,
    storageBlocked: true,
    base: { known: true, distance: 20 },
    workAvailable: true
  })
  assert.notEqual(decision.action, 'return_base')
  assert.notEqual(decision.action, 'deposit')
})

test('Brain mantém histórico limitado de decisões para o painel', () => {
  const brain = new Brain({ now: () => 1000 })
  for (let i = 0; i < 25; i++) brain.decide({ workAvailable: true, workGoal: 'carvão' })
  const status = brain.status()
  assert.equal(status.history.length, 10)
  assert.equal(status.history[0].action, 'work')
  assert.equal(status.history[0].branch, 'goal:carvão')
  assert.equal(status.history[0].at, 1000)
})

test('Brain exporta e restaura falhas, backoff e progresso', () => {
  let now = 1000
  const brain = new Brain({ now: () => now })
  brain.decide({ workAvailable: true })
  brain.failed('work')
  brain.succeeded('work')
  const saved = brain.exportState()
  const restored = new Brain({ now: () => now })
  restored.restoreState(saved)
  assert.deepEqual(restored.exportState(), saved)
})

test('nudgeAfter só dispara após inatividade suficiente', () => {
  assert.equal(nudgeAfter(1000, 900, 950, 100), false)
  assert.equal(nudgeAfter(1100, 900, 950, 100), true)
})
