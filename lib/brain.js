'use strict'

// Cérebro do bot principal: rede determinística de decisão.
//
// Os reflexos físicos (lutar/fugir/comer sozinho) continuam fora daqui e sempre
// vencem. O cérebro combina sinais sensoriais, drives e ações ramificadas em
// lib/brain-network.js; o executor em index.js traduz a intenção usando as
// capacidades que já existem: rotina, autonomia, sono, estoque e resgate.

const { humanPauseMs } = require('./routine')
const { runNetwork } = require('./brain-network')

const ACTION_BACKOFF = {
  rescue: 90000,
  eat: 5000,
  seek_food: 30000,
  sleep: 60000,
  shelter: 60000,
  return_base: 90000,
  deposit: 300000,
  cook: 60000,
  craft_torches: 60000,
  work: 30000,
  follow_owner: 5000,
  wander: 8000,
  wait: 3000,
  escape_danger: 5000,
  yield_reflex: 1000
}

const SOURCE_BY_ACTION = {
  eat: 'survival',
  seek_food: 'survival',
  sleep: 'routine',
  shelter: 'routine',
  return_base: 'logistics',
  deposit: 'logistics',
  cook: 'routine',
  craft_torches: 'routine',
  work: 'autonomy',
  follow_owner: 'social',
  wander: 'idle',
  wait: 'brain'
}

const PRIORITY_BY_ACTION = {
  eat: 20,
  seek_food: 21,
  sleep: 30,
  shelter: 31,
  return_base: 40,
  deposit: 41,
  cook: 50,
  craft_torches: 50,
  work: 60,
  follow_owner: 70,
  wander: 80,
  wait: 50
}

function hashContext(context) {
  const values = [
    context.health, context.food, context.freeSlots, context.botY, context.baseY,
    context.base?.distance, context.night, context.inWater, context.underground,
    context.threat, context.inDanger, context.hasFood, context.foodSourceNearby,
    context.storageConfigured, context.storageBlocked, context.workAvailable,
    context.ownerNearby, context.rawFood, context.torches, context.coal,
    context.routineDecision?.phase, context.routineDecision?.action, context.previousAction
  ]
  let hash = 2166136261
  for (const value of values) {
    const text = value == null ? '' : String(value)
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    hash ^= 0xff
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

// PRNG determinístico usado só para o tempo de pausa. A decisão em si não usa
// aleatoriedade; a mesma entrada produz sempre a mesma pausa.
function seededRandom(seed) {
  let state = seed || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

function decideBrain({
  health = 20,
  food = 20,
  hasFood = false,
  foodSourceNearby = false,
  threat = false,
  inDanger = false,
  inWater = false,
  underground = false,
  night = false,
  bedNearby = false,
  botY = 0,
  baseY = null,
  base = { known: false, distance: null },
  freeSlots = 36,
  storageConfigured = false,
  storageBlocked = false,
  rescueBlocked = false,
  sleepBlocked = false,
  workAvailable = false,
  workGoal = null,
  ownerNearby = false,
  rawFood = 0,
  torches = 16,
  coal = 0,
  previousAction = null,
  routineDecision = null,
  now = Date.now(),
  random = () => 0.5
} = {}) {
  const make = (action, reason, source = 'brain', details = {}) => ({
    action,
    reason,
    source,
    priority: details.priority ?? 50,
    pauseMs: humanPauseMs(action, random),
    ...details
  })
  const nearBase = Boolean(base?.known) && Number(base.distance) <= 6
  const baseAbove = Number.isFinite(baseY) ? baseY - botY > 10 : false

  // 1. Segurança. O executor cede aos reflexos; não inicia nada novo.
  if (health <= 0) return make('wait', 'sem vida; aguardando respawn', 'safety', { priority: 0 })
  if (inDanger) return make('escape_danger', 'lava/fogo/perigo imediato', 'safety', { priority: 1 })
  if (threat) return make('yield_reflex', 'ameaça próxima; reflexo de combate/fuga', 'safety', { priority: 2 })

  // 2. Resgate. Água/caverna fechada ou subsolo sem trabalho: sobe antes de
  // tentar estoque/base. É a correção para o bot preso em y=12.
  if (inWater) {
    return rescueBlocked
      ? make('wait', 'resgate em recuo; não iniciar outra ação na água', 'rescue', {
        priority: 10, branch: 'water_wait', path: ['sensory:wet', 'drive:escape', 'action:wait']
      })
      : make('rescue', 'dentro de água; buscar apoio/superfície', 'rescue', {
        priority: 10, branch: 'water', path: ['sensory:wet', 'drive:escape', 'action:rescue', 'branch:water']
      })
  }
  if (underground && baseAbove && !workAvailable && !rescueBlocked) {
    return make('rescue', 'subsolo sem meta e base acima; subir para a superfície', 'rescue', {
      priority: 11, branch: 'cave', path: ['sensory:deep', 'drive:escape', 'action:rescue', 'branch:cave']
    })
  }
  if (freeSlots <= 3 && baseAbove && !storageBlocked && !rescueBlocked) {
    return make('rescue', 'mochila cheia no subsolo; subir e guardar', 'rescue', {
      priority: 12, branch: 'cave_cargo', path: ['sensory:cargo', 'sensory:deep', 'action:rescue', 'branch:cave']
    })
  }

  // 3. Rede determinística. Camada sensorial → drives → ações → ramo.
  const network = runNetwork({
    health,
    food,
    hasFood,
    foodSourceNearby,
    threat,
    inDanger,
    inWater,
    underground,
    night,
    bedNearby,
    botY,
    baseY,
    base,
    freeSlots,
    storageConfigured,
    storageBlocked,
    rescueBlocked,
    sleepBlocked,
    workAvailable,
    workGoal,
    ownerNearby,
    rawFood,
    torches,
    coal,
    previousAction,
    routineDecision
  })
  const action = network.selected.action
  const routineMatch = routineDecision?.action === action
  return make(action, routineMatch ? routineDecision.reason : network.reason,
    routineMatch ? 'routine' : SOURCE_BY_ACTION[action] || 'brain', {
      priority: PRIORITY_BY_ACTION[action] ?? 50,
      phase: routineDecision?.phase,
      phaseLabel: routineDecision?.phaseLabel,
      branch: network.branch,
      path: network.path,
      confidence: network.confidence,
      scores: network.scores,
      drives: network.drives,
      activeDrives: network.activeDrives,
      alternatives: network.ranked.slice(0, 3)
    })
}

class Brain {
  constructor({ now = () => Date.now(), random = null } = {}) {
    this.now = now
    this.random = random
    this.current = null
    this.failures = new Map()
    this.blockedUntil = new Map()
    this.startedAt = 0
    this.completed = 0
    this.history = []
  }

  record(decision) {
    this.history.push({
      at: this.now(),
      action: decision.action,
      branch: decision.branch || null,
      source: decision.source,
      confidence: decision.confidence ?? null,
      reason: decision.reason
    })
    if (this.history.length > 20) this.history.splice(0, this.history.length - 20)
  }

  blocked(action) {
    return (this.blockedUntil.get(action) || 0) > this.now()
  }

  decide(context) {
    const enriched = { ...context, previousAction: this.current?.action || null }
    const random = this.random || seededRandom(hashContext(enriched))
    const decision = decideBrain({
      ...enriched,
      rescueBlocked: this.blocked('rescue'),
      sleepBlocked: this.blocked('sleep') || this.blocked('shelter'),
      storageBlocked: Boolean(context.storageBlocked) || this.blocked('deposit') || this.blocked('return_base'),
      now: this.now(),
      random
    })
    this.current = decision
    this.record(decision)
    return decision
  }

  begin(action) {
    this.startedAt = this.now()
    this.current = this.current ? { ...this.current, action } : { action }
  }

  succeeded(action) {
    this.failures.delete(action)
    this.blockedUntil.delete(action)
    this.completed++
  }

  failed(action, error = null, retryMs = ACTION_BACKOFF[action] || 30000) {
    const count = (this.failures.get(action) || 0) + 1
    this.failures.set(action, count)
    const delay = Math.max(1000, Number(retryMs) || 30000) * Math.min(count, 3)
    this.blockedUntil.set(action, this.now() + delay)
    return {
      action,
      count,
      blockedUntil: this.blockedUntil.get(action),
      error: error?.message || String(error || '')
    }
  }

  status() {
    return {
      enabled: Boolean(this.current),
      current: this.current,
      failures: Object.fromEntries(this.failures),
      blockedUntil: Object.fromEntries(this.blockedUntil),
      runningMs: this.startedAt ? Math.max(0, this.now() - this.startedAt) : 0,
      completed: this.completed,
      history: this.history.slice(-10)
    }
  }

  exportState() {
    return {
      failures: Object.fromEntries(this.failures),
      blockedUntil: Object.fromEntries(this.blockedUntil),
      completed: this.completed,
      history: this.history.slice(-10)
    }
  }

  restoreState(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return
    for (const [action, count] of Object.entries(data.failures || {})) {
      if (Number.isFinite(Number(count)) && Number(count) > 0) this.failures.set(action, Number(count))
    }
    for (const [action, until] of Object.entries(data.blockedUntil || {})) {
      if (Number.isFinite(Number(until))) this.blockedUntil.set(action, Number(until))
    }
    this.completed = Math.max(0, Number(data.completed) || 0)
    if (Array.isArray(data.history)) this.history = data.history.slice(-20)
  }
}

function nudgeAfter(now, lastProgress, lastMove, idleMs = 120000) {
  return Number(now) - Math.max(Number(lastProgress) || 0, Number(lastMove) || 0) >= idleMs
}

module.exports = { Brain, decideBrain, seededRandom, hashContext, nudgeAfter, ACTION_BACKOFF }
