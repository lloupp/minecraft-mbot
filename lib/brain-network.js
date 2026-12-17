'use strict'

// Rede neural determinística do cérebro.
//
// Não é um modelo treinado: é um grafo pequeno e auditável de neurônios
// sensoriais, drives e ações. Os pesos são fixos; a mesma entrada produz sempre
// a mesma saída. Conexões inibitórias impedem trabalho/social quando há perigo,
// noite, água ou mochila cheia. Cada ação pode ramificar em subcaminhos.

const ACTIONS = [
  'eat', 'seek_food', 'sleep', 'shelter', 'return_base', 'deposit',
  'cook', 'craft_torches', 'work', 'follow_owner', 'wander', 'wait'
]

const REASONS = {
  eat: 'drive de nutrição ativado',
  seek_food: 'nutrição e fonte de comida ativadas',
  sleep: 'drive de descanso encontrou cama',
  shelter: 'drive de descanso sem cama',
  return_base: 'drive de organização/base ativado',
  deposit: 'organização e proximidade do estoque ativadas',
  cook: 'rotina da noite e comida crua ativadas',
  craft_torches: 'rotina da noite e carvão ativados',
  work: 'drive de progressão ativado',
  follow_owner: 'drive social ativado',
  wander: 'drive de exploração ativado',
  wait: 'inibição/refratário mantém o bot em repouso'
}

const clamp01 = (value) => Math.min(1, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0))

function normalizeInputs(context = {}) {
  const food = clamp01((18 - Number(context.food ?? 20)) / 18)
  const injury = clamp01((20 - Number(context.health ?? 20)) / 20)
  const cargo = clamp01(1 - Number(context.freeSlots ?? 36) / 36)
  const baseDistance = Number(context.base?.distance)
  const atBase = Boolean(context.base?.known) && Number.isFinite(baseDistance) && baseDistance <= 6
  const phase = context.routineDecision?.phase
  const routineAction = context.routineDecision?.action || null
  return {
    hunger: food,
    injury,
    cargo,
    cargoFull: Number(context.freeSlots ?? 36) <= 0,
    night: context.night ? 1 : 0,
    bed: context.bedNearby ? 1 : 0,
    wet: context.inWater ? 1 : 0,
    deep: context.underground ? 1 : 0,
    danger: context.threat || context.inDanger ? 1 : 0,
    hasFood: context.hasFood ? 1 : 0,
    foodNearby: context.foodSourceNearby ? 1 : 0,
    storageReady: context.storageConfigured && !context.storageBlocked ? 1 : 0,
    storageBlocked: context.storageBlocked ? 1 : 0,
    atBase,
    work: context.workAvailable ? 1 : 0,
    owner: context.ownerNearby ? 1 : 0,
    dusk: phase === 'dusk' ? 1 : 0,
    routineWait: phase === 'dusk' && routineAction === 'wait' ? 1 : 0,
    routineAction,
    rawFood: Number(context.rawFood ?? 0) >= 3 ? 1 : 0,
    torchNeed: Number(context.torches ?? 16) < 16 && Number(context.coal ?? 0) > 0 ? 1 : 0,
    sleepBlocked: context.sleepBlocked ? 1 : 0,
    rescueBlocked: context.rescueBlocked ? 1 : 0,
    previous: context.previousAction || null,
    workGoal: context.workGoal || null
  }
}

// Camada oculta de drives. Cada drive combina vários sinais com pesos fixos.
function activateDrives(s) {
  return {
    preserve: Math.max(s.hunger, s.injury, s.danger),
    nourish: s.hunger * (s.hasFood ? 1 : s.foodNearby ? 0.85 : 0.25),
    rest: s.night * (s.bed ? 1 : 0.75),
    organize: s.cargo * s.storageReady,
    progress: s.work * (1 - s.night) * (1 - s.cargoFull),
    social: s.owner * (1 - s.work) * (1 - s.night),
    explore: (1 - s.work) * (1 - s.owner) * (1 - s.night),
    evening: s.dusk,
    escape: Math.max(s.wet, s.deep * (1 - s.work), s.danger)
  }
}

function branchFor(action, s) {
  if (action === 'eat') return s.hasFood ? 'inventory' : 'forage'
  if (action === 'seek_food') return s.foodNearby ? 'nearby_source' : 'search'
  if (action === 'sleep') return 'bed'
  if (action === 'shelter') return 'dig_shelter'
  if (action === 'return_base') return s.deep ? 'climb_then_travel' : 'walk'
  if (action === 'deposit') return 'central_chest'
  if (action === 'cook') return 'furnace'
  if (action === 'craft_torches') return 'crafting_table'
  if (action === 'work') return s.workGoal ? `goal:${s.workGoal}` : 'autonomy'
  if (action === 'follow_owner') return 'follow'
  if (action === 'wander') return s.atBase ? 'near_base' : 'local_explore'
  return 'refractory'
}

function scoreActions(s, d) {
  const scores = {
    eat: 6 * d.nourish + 2 * d.preserve,
    seek_food: 4 * d.nourish + 2 * s.foodNearby + 4 * s.injury,
    sleep: 5 * d.rest * s.bed,
    shelter: 4.5 * d.rest * (1 - s.bed),
    return_base: 4 * d.organize * (1 - s.atBase) + 3 * s.dusk * (1 - s.atBase),
    deposit: 5 * d.organize * s.atBase + 3 * s.dusk * s.atBase * s.cargo,
    cook: 4 * s.dusk * s.atBase * s.rawFood,
    craft_torches: 3.5 * s.dusk * s.atBase * s.torchNeed,
    work: 3 * d.progress,
    follow_owner: 2.5 * d.social,
    wander: d.explore + 0.2,
    wait: s.routineWait ? 6 : 0.1
  }

  // Bônus da agenda: a rotina continua sendo uma entrada forte, mas não um
  // comando absoluto. Segurança/sobrevivência podem vencê-la.
  if (s.routineAction && Object.hasOwn(scores, s.routineAction)) scores[s.routineAction] += 2

  // Conexões inibitórias.
  if (!s.hasFood) scores.eat = 0
  if (s.sleepBlocked) {
    scores.sleep = 0
    scores.shelter = 0
  }
  if (s.storageBlocked) {
    scores.return_base = 0
    scores.deposit = 0
  }
  if (s.atBase) scores.return_base = 0
  if (!s.atBase) {
    scores.deposit = 0
    scores.cook = 0
    scores.craft_torches = 0
  }
  if (s.night) {
    scores.work *= 0.05
    scores.follow_owner *= 0.05
    scores.wander *= 0.05
  }
  if (s.wet || s.danger) {
    for (const action of ['work', 'follow_owner', 'wander', 'cook', 'craft_torches']) scores[action] *= 0.02
  }
  if (s.cargoFull && s.storageBlocked) scores.work *= 0.15

  // Histerese: pequeno bônus para a ação anterior evita oscilação. Nunca
  // supera uma conexão de segurança/sobrevivência forte.
  if (s.previous && s.previous in scores) scores[s.previous] += 0.15
  return scores
}

function runNetwork(context = {}) {
  const signals = normalizeInputs(context)
  const drives = activateDrives(signals)
  const scores = scoreActions(signals, drives)
  const ranked = ACTIONS
    .map((action) => ({ action, score: scores[action] }))
    .sort((a, b) => b.score - a.score || ACTIONS.indexOf(a.action) - ACTIONS.indexOf(b.action))
  const selected = ranked[0]
  const runnerUp = ranked[1]
  const activeDrives = Object.entries(drives)
    .filter(([, value]) => value >= 0.25)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value: Number(value.toFixed(3)) }))
  return {
    selected,
    scores: Object.fromEntries(Object.entries(scores).map(([key, value]) => [key, Number(value.toFixed(3))])),
    drives: Object.fromEntries(Object.entries(drives).map(([key, value]) => [key, Number(value.toFixed(3))])),
    signals,
    activeDrives,
    ranked,
    branch: branchFor(selected.action, signals),
    path: [
      ...activeDrives.slice(0, 3).map((drive) => `drive:${drive.name}`),
      `action:${selected.action}`,
      `branch:${branchFor(selected.action, signals)}`
    ],
    confidence: clamp01((selected.score - runnerUp.score) / (selected.score + 1)),
    reason: REASONS[selected.action]
  }
}

module.exports = { runNetwork, normalizeInputs, activateDrives, scoreActions, branchFor, ACTIONS, REASONS }
