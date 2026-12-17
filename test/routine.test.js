const test = require('node:test')
const assert = require('node:assert/strict')

const {
  phaseFor,
  normalizeTimeOfDay,
  humanPauseMs,
  phaseLine,
  decideRoutine,
  PHASES,
  PAUSE_RANGES,
  EAT_AT,
  FREE_SLOTS_LIMIT
} = require('../lib/routine')

const decide = (overrides = {}) => decideRoutine({ random: () => 0, ...overrides })
const base = (distance) => ({ known: true, distance })

test('fases do dia seguem o relógio do Minecraft', () => {
  assert.equal(phaseFor(0), 'dawn')
  assert.equal(phaseFor(1000), 'dawn')
  assert.equal(phaseFor(3000), 'morning')
  assert.equal(phaseFor(5900), 'morning')
  assert.equal(phaseFor(6000), 'afternoon')
  assert.equal(phaseFor(10999), 'afternoon')
  assert.equal(phaseFor(11000), 'dusk')
  assert.equal(phaseFor(12541), 'dusk')
  assert.equal(phaseFor(12542), 'night')
  assert.equal(phaseFor(18000), 'night')
  assert.equal(phaseFor(23459), 'night')
  assert.equal(phaseFor(23460), 'dawn')
})

test('fase normaliza horários fora da faixa e inválidos', () => {
  assert.equal(phaseFor(24000 + 3000), 'morning')
  assert.equal(phaseFor(-1), 'dawn') // 23999 = 5h59, logo antes de amanhecer
  assert.equal(phaseFor('abc'), 'afternoon') // 6000 = meio-dia
  assert.equal(normalizeTimeOfDay(24001), 1)
})

test('de noite, cama por perto manda dormir; sem cama, abriga', () => {
  const withBed = decide({ timeOfDay: 14000, bedNearby: true })
  assert.equal(withBed.action, 'sleep')
  assert.equal(withBed.phase, 'night')
  assert.equal(withBed.phaseLabel, PHASES.night)

  const noBed = decide({ timeOfDay: 14000, bedNearby: false })
  assert.equal(noBed.action, 'shelter')
})

test('anoitecer: volta para a base antes de guardar', () => {
  const decision = decide({
    timeOfDay: 11500,
    base: base(40),
    cargo: 30,
    storageConfigured: true
  })
  assert.equal(decision.action, 'return_base')
})

test('anoitecer na base: guarda carga, cozinha ou faz tochas', () => {
  assert.equal(
    decide({ timeOfDay: 11500, base: base(2), cargo: 5, storageConfigured: true }).action,
    'deposit'
  )
  assert.equal(
    decide({ timeOfDay: 11500, base: base(2), cargo: 0, rawFood: 4 }).action,
    'cook'
  )
  assert.equal(
    decide({ timeOfDay: 11500, base: base(2), cargo: 0, rawFood: 0, torches: 2, coal: 2 }).action,
    'craft_torches'
  )
  assert.equal(
    decide({ timeOfDay: 11500, base: base(2), cargo: 0, rawFood: 0, torches: 16, coal: 0 }).action,
    'wait'
  )
})

test('de dia come antes de trabalhar quando a fome aperta', () => {
  const decision = decide({ timeOfDay: 3000, food: EAT_AT - 1, hasFood: true, workAvailable: true })
  assert.equal(decision.action, 'eat')
})

test('sem comida, fome não impede o trabalho', () => {
  const decision = decide({ timeOfDay: 3000, food: 5, hasFood: false, workAvailable: true })
  assert.equal(decision.action, 'work')
})

test('mochila quase cheia pede retorno à base; longe demais na tarde também', () => {
  const full = decide({ timeOfDay: 3000, base: base(20), freeSlots: FREE_SLOTS_LIMIT, storageConfigured: true })
  assert.equal(full.action, 'return_base')
  assert.match(full.reason, /mochila/)

  const far = decide({ timeOfDay: 8000, base: base(90), freeSlots: 20 })
  assert.equal(far.action, 'return_base')
  assert.match(far.reason, /tarde/)
})

test('contagem de itens não força retorno: 30 itens podem ocupar poucos slots', () => {
  const decision = decide({ timeOfDay: 3000, base: base(20), cargo: 30, freeSlots: 20, workAvailable: true })
  assert.equal(decision.action, 'work')
})

test('dia normal executa o trabalho e sem meta ronda a base', () => {
  assert.equal(decide({ timeOfDay: 3000, workAvailable: true }).action, 'work')
  assert.equal(decide({ timeOfDay: 3000, workAvailable: false }).action, 'wander')
})

test('sem meta e longe da base, volta em vez de rondar no subsolo', () => {
  const decision = decide({ timeOfDay: 3000, workAvailable: false, base: base(52) })
  assert.equal(decision.action, 'return_base')
  assert.match(decision.reason, /sem meta/)
})

test('recuo após falha: não insiste em base/baú a cada segundo', () => {
  const dawn = decide({ timeOfDay: 11500, base: base(40), cargo: 30, storageConfigured: true, canReturnBase: false })
  assert.notEqual(dawn.action, 'return_base')

  const deposit = decide({ timeOfDay: 11500, base: base(2), cargo: 5, storageConfigured: true, canDeposit: false })
  assert.notEqual(deposit.action, 'deposit')

  const day = decide({ timeOfDay: 8000, base: base(90), cargo: 0, canReturnBase: false, workAvailable: true })
  assert.equal(day.action, 'work')

  // Mochila cheia e baú bloqueado: não volta à base em loop nem tenta coletar.
  const full = decide({ timeOfDay: 8000, base: base(20), freeSlots: 0, canDeposit: false, workAvailable: true })
  assert.equal(full.action, 'wander')
})

test('ameaça, pausa e mastigação seguram a rotina', () => {
  assert.equal(decide({ timeOfDay: 3000, threat: true }).action, 'wait')
  assert.equal(decide({ timeOfDay: 3000, pauseUntil: 5000, now: 4000 }).action, 'wait')
  assert.equal(decide({ timeOfDay: 3000, eating: true }).action, 'wait')
})

test('pausa humana respeita os limites de cada ação e o sorteio', () => {
  for (const [action, [min, max]] of Object.entries(PAUSE_RANGES)) {
    assert.equal(humanPauseMs(action, () => 0), min)
    assert.equal(humanPauseMs(action, () => 1), max)
    const middle = humanPauseMs(action, () => 0.5)
    assert.ok(middle >= min && middle <= max)
  }
  assert.equal(humanPauseMs('desconhecida', () => 0), 1000)
  assert.equal(humanPauseMs('work', () => 2), PAUSE_RANGES.work[1])
})

test('falas de transição são curtas e não duplicam a noite', () => {
  assert.match(phaseLine('dawn'), /Bom dia/)
  assert.match(phaseLine('dusk'), /anoitecendo/)
  assert.equal(phaseLine('night'), null)
  assert.equal(phaseLine('morning'), null)
})
