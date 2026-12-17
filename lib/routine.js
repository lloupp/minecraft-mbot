'use strict'

// Rotina diária do bot principal.
//
// A política é pura de propósito: recebe fatos observáveis (hora do jogo, fome,
// carga, base, cama, ameaça) e devolve a próxima atividade. Quem executa é o
// index.js, com as mesmas funções já usadas pelos comandos (!minerar, !guardar,
// passar a noite). Sem bot, sem rede e sem timers aqui, para poder testar.

const NIGHT_START = 12542 // monstros aparecem; dá para dormir
const NIGHT_END = 23460   // fim da noite (mesmo valor de lib/night.js)
const DAWN_END = 1500     // 6h–7h30: acordar
const MORNING_END = 6000  // meio-dia
const AFTERNOON_END = 11000

const EAT_AT = 16          // fome (0–20) a partir da qual come se tiver comida
const FREE_SLOTS_LIMIT = 3 // slots livres antes de pensar em voltar ao baú
const FAR_FROM_BASE = 64   // depois disso, a tarde pede retorno
const NEAR_BASE = 6

const PHASES = {
  dawn: 'amanhecer',
  morning: 'manhã',
  afternoon: 'tarde',
  dusk: 'anoitecer',
  night: 'noite'
}

const PAUSE_RANGES = {
  work: [1200, 3200],
  eat: [900, 1800],
  return_base: [600, 1400],
  deposit: [800, 1600],
  cook: [1500, 3000],
  craft_torches: [1000, 2200],
  sleep: [1500, 3000],
  shelter: [800, 1600],
  wander: [4000, 9000],
  wait: [3000, 7000]
}

// Aceita bot.time.timeOfDay/dayTime e nunca devolve valor fora de 0–23999.
function normalizeTimeOfDay(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 6000
  return ((Math.floor(number) % 24000) + 24000) % 24000
}

// 0 = 6h, 6000 = meio-dia, 12000 = 18h, 18000 = meia-noite.
function phaseFor(timeOfDay) {
  const t = normalizeTimeOfDay(timeOfDay)
  if (t >= NIGHT_START && t < NIGHT_END) return 'night'
  if (t >= NIGHT_END || t < DAWN_END) return 'dawn'
  if (t < MORNING_END) return 'morning'
  if (t < AFTERNOON_END) return 'afternoon'
  return 'dusk'
}

// Pausa humana entre ações: curta no trabalho, longa à toa. `random` é injetado
// nos testes para o resultado ser determinístico.
function humanPauseMs(action, random = Math.random) {
  const [min, max] = PAUSE_RANGES[action] || [1000, 2500]
  const sample = Number(random())
  const ratio = Number.isFinite(sample) ? Math.min(1, Math.max(0, sample)) : 0
  return Math.round(min + (max - min) * ratio)
}

// Frase curta de transição. Noite fica sem fala: lib/night.js já avisa
// "Vou dormir" / "Vou me abrigar".
function phaseLine(phase) {
  if (phase === 'dawn') return 'Bom dia!'
  if (phase === 'dusk') return 'Está anoitecendo; vou me recolher.'
  return null
}

// Decide a próxima atividade. Retorna sempre { action, reason, phase,
// phaseLabel, pauseMs }. As ações são resolvidas pelo index.js.
function decideRoutine({
  timeOfDay = 0,
  food = 20,
  health = 20,
  hasFood = false,
  cargo = 0,
  freeSlots = 36,
  storageConfigured = false,
  base = {},
  bedNearby = false,
  workAvailable = false,
  canReturnBase = true,
  canDeposit = true,
  rawFood = 0,
  torches = 0,
  coal = 0,
  threat = false,
  eating = false,
  now = Date.now(),
  pauseUntil = 0,
  random = Math.random
} = {}) {
  const phase = phaseFor(timeOfDay)
  const phaseLabel = PHASES[phase]
  const known = Boolean(base?.known)
  const distance = Number.isFinite(Number(base?.distance)) ? Number(base.distance) : null
  const nearBase = known && (distance == null || distance <= NEAR_BASE)

  const make = (action, reason) => ({
    action,
    reason,
    phase,
    phaseLabel,
    pauseMs: humanPauseMs(action, random)
  })

  // O reflexo de combate/fuga roda fora da rotina. Enquanto ele age, a rotina
  // não inicia nada novo.
  if (pauseUntil > now) return make('wait', 'pausa entre ações')
  if (eating) return make('wait', 'comendo')
  if (threat) return make('wait', 'ameaça por perto; o reflexo cuida')
  if (health <= 0) return make('wait', 'sem vida')

  if (phase === 'night') {
    return bedNearby
      ? make('sleep', 'noite com cama por perto')
      : make('shelter', 'noite sem cama')
  }

  if (phase === 'dusk') {
    if (known && !nearBase && canReturnBase) return make('return_base', 'anoitecendo; voltando para a base')
    if (storageConfigured && cargo > 0 && canDeposit) return make('deposit', 'guardar a carga antes da noite')
    if (rawFood >= 3) return make('cook', 'cozinhar antes de dormir')
    if (torches < 16 && coal > 0) return make('craft_torches', 'fazer tochas para a noite')
    return make('wait', 'fim do dia; descansar na base')
  }

  // amanhecer, manhã e tarde: sobreviver primeiro, depois progredir.
  if (food <= EAT_AT && hasFood) return make('eat', 'fome')

  // Espaço real na mochila, não contagem de itens: 61 blocos ocupam um slot.
  const wantsSlotsTrip = freeSlots <= FREE_SLOTS_LIMIT && canDeposit
  const wantsTimeTrip = phase === 'afternoon' && distance > FAR_FROM_BASE
  if (known && !nearBase && canReturnBase && (wantsSlotsTrip || wantsTimeTrip)) {
    return make('return_base', wantsSlotsTrip ? 'mochila quase cheia' : 'tarde longe da base')
  }

  // Baú cheio e mochila sem espaço: não adianta voltar nem começar coleta.
  if (freeSlots <= 0 && !canDeposit) return make('wander', 'mochila cheia; baú sem espaço')

  if (workAvailable) return make('work', 'trabalho do dia')

  // Sem meta e longe da base (inclusive no fundo da mina): volta para casa em
  // vez de rondar no subsolo.
  if (known && !nearBase && canReturnBase) return make('return_base', 'sem meta; voltar para a base')

  return make('wander', 'sem meta pendente; rondar a base')
}

module.exports = {
  NIGHT_START,
  NIGHT_END,
  DAWN_END,
  MORNING_END,
  AFTERNOON_END,
  EAT_AT,
  FREE_SLOTS_LIMIT,
  FAR_FROM_BASE,
  NEAR_BASE,
  PHASES,
  PAUSE_RANGES,
  normalizeTimeOfDay,
  phaseFor,
  humanPauseMs,
  phaseLine,
  decideRoutine
}
