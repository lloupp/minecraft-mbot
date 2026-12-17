// lib/climb.js
// Sobe em trechos curtos antes de uma viagem longa. Primeiro tenta o pathfinder;
// se ele não achar rota (visto em minas fechadas), sobe por uma escada manual
// segura: escolhe uma direção, limpa o espaço da cabeça e sobe um degrau.

const { Movements, goals } = require('mineflayer-pathfinder')
const { Vec3 } = require('vec3')

const CLIMB_STEP = 12
const STEP_TIMEOUT_MS = 30000
const MAX_STALLS = 3
const CLIMB_MARGIN = 10 // só sobe se o destino estiver mais de 10 blocos acima

const DANGEROUS = /(^|_)(lava|water|magma|fire|sweet_berry_bush|cactus)(_|$)/
const UNDIGGABLE = /(^|_)(bedrock|barrier|command_block|structure_block|structure_void|end_portal_frame|jigsaw)(_|$)/
const FALLING = /(^|_)(sand|red_sand|gravel)(_|$)/
const WATER = /(^|_)(water|bubble_column)(_|$)/
const AIR = (block) => !block || block.boundingBox === 'empty'
const SOLID = (block) => Boolean(block && block.boundingBox === 'block')
const safeBlock = (block) => Boolean(block && !DANGEROUS.test(block.name))
const emptyOrSafe = (block) => AIR(block) || WATER.test(block.name) || (safeBlock(block) && !UNDIGGABLE.test(block.name))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function needsClimb(bot, targetY, margin = CLIMB_MARGIN) {
  const y = bot?.entity?.position?.y
  return Number.isFinite(y) && Number.isFinite(targetY) && targetY - y > margin
}

function climbMovements(bot) {
  const moves = new Movements(bot)
  moves.canDig = true
  moves.allow1by1towers = true
  moves.allowParkour = false
  moves.maxDropDown = 0
  return moves
}

async function stepTo(bot, y, timeoutMs) {
  let timer
  await Promise.race([
    bot.pathfinder.goto(new goals.GoalY(y)).catch(() => {}),
    new Promise((resolve) => { timer = setTimeout(() => { bot.pathfinder.setGoal?.(null); resolve() }, timeoutMs) })
  ])
  clearTimeout(timer)
}

async function digForStep(bot, block, timeoutMs = 8000) {
  if (AIR(block) || WATER.test(block.name || '')) return true
  if (!emptyOrSafe(block)) return false
  if (typeof bot.canDigBlock === 'function') {
    try {
      if (!bot.canDigBlock(block)) return false
    } catch {
      return false
    }
  }
  let timer
  try {
    await Promise.race([
      bot.dig(block),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('escavação demorou')), timeoutMs)
      })
    ])
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

// Em água, o caminho mais simples é cavar para cima e nadar. Não precisa de
// apoio: o bot sobe enquanto limpa o bloco da cabeça e o teto imediato.
async function swimOut(bot, targetY, {
  isCancelled = () => false,
  maxStalls = 3,
  maxSteps = 40,
  targetXZ = null,
  log = () => {}
} = {}) {
  const start = bot?.entity?.position?.y
  if (!Number.isFinite(start) || !Number.isFinite(targetY)) return { ok: false, climbed: 0, steps: 0, stalls: 0, y: start }
  let steps = 0
  let stalls = 0
  while (!isCancelled() && bot.entity.position.y < targetY - 2 && steps < maxSteps && stalls < maxStalls) {
    const p = bot.entity.position
    if (bot.health <= 6) break
    const feet = bot.blockAt(p)
    if (feet && !WATER.test(feet.name || '') && feet.boundingBox === 'block') {
      // Saiu da água: a escada normal assume daqui.
      break
    }
    const cx = Math.floor(p.x)
    const cy = Math.floor(p.y)
    const cz = Math.floor(p.z)
    const head = new Vec3(cx, cy + 1, cz)
    const top = new Vec3(cx, cy + 2, cz)
    const headBlock = bot.blockAt(head)
    const topBlock = bot.blockAt(top)
    if ((topBlock && /(^|_)lava(_|$)/.test(topBlock.name)) || (headBlock && /(^|_)lava(_|$)/.test(headBlock.name))) {
      log('[subir] nado interrompido: lava acima')
      break
    }
    if ((topBlock && FALLING.test(topBlock.name)) || (headBlock && FALLING.test(headBlock.name))) {
      log('[subir] nado interrompido: areia/cascalho acima')
      break
    }
    const beforeY = bot.entity.position.y
    if (!await digForStep(bot, headBlock) || !await digForStep(bot, topBlock)) {
      stalls++
      continue
    }
    // Nadar para fora da coluna, não só pular no lugar. Quando há base, usa
    // a direção dela; sem base, alterna direções para procurar terra seca.
    if (targetXZ && typeof bot.lookAt === 'function') {
      try { await bot.lookAt(new Vec3(targetXZ.x, bot.entity.position.y, targetXZ.z), true) } catch {}
    } else if (typeof bot.lookAt === 'function' && steps % 4 === 0) {
      const yaw = (Math.floor(steps / 4) % 4) * (Math.PI / 2)
      const target = new Vec3(p.x + Math.sin(yaw) * 4, p.y, p.z + Math.cos(yaw) * 4)
      try { await bot.lookAt(target, true) } catch {}
    }
    bot.setControlState?.('forward', true)
    bot.setControlState?.('jump', true)
    await sleep(500)
    bot.clearControlStates?.()
    await sleep(100)
    if (bot.entity.position.y > beforeY + 0.3) {
      stalls = 0
      steps++
      if (steps % 4 === 0) log(`[subir] nado: ${steps} blocos, y=${Math.floor(bot.entity.position.y)}`)
    } else {
      stalls++
    }
  }
  const y = bot.entity.position.y
  return { ok: y >= targetY - 2, climbed: Math.max(0, Math.round(y - start)), steps, stalls, y }
}

// Em água/ar, cria o degrau com um bloco do inventário. Usa como referência o
// chão atual ou o bloco de baixo, ambos alcançáveis a um bloco de distância.
async function placeAt(bot, reference, face, target) {
  if (typeof bot.placeBlock !== 'function') return false
  let timer
  try {
    await Promise.race([
      bot.placeBlock(reference, face),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('colocação demorou')), 5000) })
    ])
    const placed = bot.blockAt(target)
    return SOLID(placed) && safeBlock(placed)
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function ensureStepSupport(bot, floor, currentFloor) {
  const support = bot.blockAt(floor)
  if (SOLID(support) && safeBlock(support)) return true
  if (!AIR(support) && !WATER.test(support.name || '')) return false

  const placeable = (bot.inventory?.items?.() || []).find((item) =>
    /^(cobblestone|stone|deepslate|cobbled_deepslate|dirt|coarse_dirt|.*_planks|.*_log|.*_stem)$/.test(item.name))
  if (!placeable) return false
  let timer
  try {
    await Promise.race([
      bot.equip(placeable, 'hand'),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('equip demorou')), 3000) })
    ])
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }

  // Apoio direto ao lado (parede/chão adjacente).
  const refs = [
    floor.offset(0, -1, 0),
    new Vec3(currentFloor.x, currentFloor.y, currentFloor.z),
    new Vec3(currentFloor.x, currentFloor.y - 1, currentFloor.z),
    floor.offset(1, 0, 0), floor.offset(-1, 0, 0),
    floor.offset(0, 0, 1), floor.offset(0, 0, -1)
  ]
  for (const referencePos of refs) {
    const reference = bot.blockAt(referencePos)
    if (!SOLID(reference) || !safeBlock(reference)) continue
    const face = new Vec3(
      floor.x - reference.position.x,
      floor.y - reference.position.y,
      floor.z - reference.position.z
    )
    if (Math.abs(face.x) + Math.abs(face.y) + Math.abs(face.z) !== 1) continue
    if (await placeAt(bot, reference, face, floor)) return true
  }

  // Sem parede adjacente (poço de água): coloca um bloco sob o próprio bot.
  // O servidor empurra o bot para cima; no próximo laço esse bloco vira parede
  // de apoio para o degrau horizontal.
  const here = new Vec3(currentFloor.x, currentFloor.y, currentFloor.z)
  const hereBlock = bot.blockAt(here)
  if (!AIR(hereBlock) && !WATER.test(hereBlock.name || '')) return false
  const below = bot.blockAt(here.offset(0, -1, 0))
  if (!SOLID(below) || !safeBlock(below)) return false
  if (!await placeAt(bot, below, new Vec3(0, 1, 0), here)) return false
  // Ajuda o servidor a reposicionar o bot para fora do bloco recém-colocado.
  bot.setControlState?.('jump', true)
  await sleep(250)
  bot.clearControlStates?.()
  await sleep(150)
  return bot.entity.position.y > currentFloor.y + 0.2 ? 'lifted' : false
}

// Move para o próximo degrau. Primeiro tenta o pathfinder com um objetivo curto;
// se ele resolver sem andar (caminho vazio), dá um empurrão manual com salto.
async function stepUp(bot, floor, isCancelled, movements, log) {
  const previous = bot.pathfinder.movements
  const previousThink = bot.pathfinder.thinkTimeout
  bot.pathfinder.thinkTimeout = Math.min(Number(previousThink) || 10000, 1500)
  bot.pathfinder.setMovements(movements)
  const before = bot.entity.position.y
  let timer
  try {
    await Promise.race([
      bot.pathfinder.goto(new goals.GoalNear(floor.x + 0.5, floor.y + 1, floor.z + 0.5, 0.25)).catch(() => {}),
      new Promise((resolve) => { timer = setTimeout(resolve, 6000) })
    ])
    clearTimeout(timer)
    if (bot.entity.position.y <= before + 0.5 && !isCancelled()) {
      try { await bot.lookAt(new Vec3(floor.x + 0.5, floor.y + 0.5, floor.z + 0.5), true) } catch {}
      for (let i = 0; i < 3 && !isCancelled() && bot.entity.position.y <= before + 0.5; i++) {
        bot.setControlState?.('forward', true)
        bot.setControlState?.('jump', true)
        await sleep(450)
        bot.clearControlStates?.()
        await sleep(120)
      }
    }
    const climbed = bot.entity.position.y > before + 0.5
    if (!climbed) log(`[subir] degrau em ${floor.x},${floor.y},${floor.z} não moveu`)
    return climbed
  } finally {
    clearTimeout(timer)
    if (previous) bot.pathfinder.setMovements(previous)
    if (previousThink !== undefined) bot.pathfinder.thinkTimeout = previousThink
  }
}

// Escada manual de emergência. Nunca cava o bloco de apoio: o usa como degrau.
// Evita lava/água, blocos que caem e blocos indescaváveis. Devolve o progresso.
async function stairOut(bot, targetY, {
  isCancelled = () => false,
  maxStalls = MAX_STALLS,
  maxSteps = 80,
  targetXZ = null,
  movements = null,
  log = () => {}
} = {}) {
  const start = bot?.entity?.position?.y
  if (!Number.isFinite(start) || !Number.isFinite(targetY)) return { ok: false, climbed: 0, steps: 0, stalls: 0, y: start }
  if (start >= targetY - 2) return { ok: true, climbed: 0, steps: 0, stalls: 0, y: start }
  if (!bot.blockAt || typeof bot.dig !== 'function' || !bot.pathfinder?.goto) {
    return { ok: false, climbed: 0, steps: 0, stalls: 0, y: start }
  }

  const feetAtStart = bot.blockAt(bot.entity.position)
  if (feetAtStart && WATER.test(feetAtStart.name || '')) {
    log('[subir] água: tentando nadar para cima primeiro')
    const swim = await swimOut(bot, targetY, { isCancelled, maxStalls, targetXZ, log })
    if (swim.ok || swim.climbed > 0) return swim
  }

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const blocked = new Set()
  let steps = 0
  let stalls = 0
  while (!isCancelled() && bot.entity.position.y < targetY - 2 && steps < maxSteps && stalls < maxStalls) {
    const p = bot.entity.position
    if (bot.health <= 6) break
    const feetBlock = bot.blockAt(p)
    if (feetBlock && DANGEROUS.test(feetBlock.name) && !WATER.test(feetBlock.name)) {
      log(`[subir] parei: bloco perigoso nos pés (${feetBlock.name})`)
      break
    }

    const cx = Math.floor(p.x)
    const cy = Math.floor(p.y)
    const cz = Math.floor(p.z)
    const candidates = []
    for (const [dx, dz] of dirs) {
      const key = `${dx},${dz}`
      if (blocked.has(key)) continue
      const floor = new Vec3(cx + dx, cy, cz + dz)
      const support = bot.blockAt(floor)
      const head = floor.offset(0, 1, 0)
      const top = floor.offset(0, 2, 0)
      // Água/ar podem virar degrau com um bloco; lava e pedra sem apoio, não.
      if (support && !AIR(support) && !WATER.test(support.name) &&
          (!SOLID(support) || !safeBlock(support))) continue
      if (!emptyOrSafe(bot.blockAt(head)) || !emptyOrSafe(bot.blockAt(top))) continue
      const above = bot.blockAt(top.offset(0, 1, 0))
      if (above && FALLING.test(above.name)) continue
      candidates.push({ key, floor, head, top })
    }
    if (!candidates.length) {
      log('[subir] sem direção segura para a escada')
      break
    }

    const candidate = candidates[0]
    const beforeY = bot.entity.position.y
    // Limpa o teto sobre o bot antes de colocar apoio ou pular: em cavernas
    // baixas, sem isso ele bate a cabeça e não sobe.
    const hereHeadOk = await digForStep(bot, bot.blockAt(new Vec3(cx, cy + 1, cz)))
    const hereTopOk = await digForStep(bot, bot.blockAt(new Vec3(cx, cy + 2, cz)))
    if (!hereHeadOk || !hereTopOk || isCancelled()) {
      blocked.add(candidate.key)
      stalls++
      continue
    }
    const support = await ensureStepSupport(bot, candidate.floor, { x: cx, y: cy, z: cz })
    if (support === 'lifted') {
      steps++
      stalls = 0
      blocked.clear()
      if (steps % 5 === 0) log(`[subir] escada: ${steps} degraus, y=${Math.floor(bot.entity.position.y)}`)
      continue
    }
    if (!support) {
      blocked.add(candidate.key)
      stalls++
      continue
    }
    const headOk = await digForStep(bot, bot.blockAt(candidate.head))
    const topOk = await digForStep(bot, bot.blockAt(candidate.top))
    if (!headOk || !topOk || isCancelled()) {
      blocked.add(candidate.key)
      stalls++
      continue
    }
    const moved = await stepUp(bot, candidate.floor, isCancelled, movements || climbMovements(bot), log)
    if (moved && bot.entity.position.y > beforeY + 0.5) {
      stalls = 0
      steps++
      blocked.clear()
      if (steps % 5 === 0) log(`[subir] escada: ${steps} degraus, y=${Math.floor(bot.entity.position.y)}`)
    } else {
      blocked.add(candidate.key)
      stalls++
    }
  }

  const y = bot.entity.position.y
  if (y < targetY - 2 && steps === 0) {
    log(`[subir] escada sem progresso (apoio/direção/salto falharam; direções bloqueadas=${blocked.size})`)
  }
  return { ok: y >= targetY - 2, climbed: Math.max(0, Math.round(y - start)), steps, stalls, y }
}

// Sobe até perto de `targetY`. Se o pathfinder empacar, tenta a escada manual.
async function climbOut(bot, targetY, { isCancelled = () => false, step = CLIMB_STEP, stepTimeoutMs = STEP_TIMEOUT_MS,
  maxStalls = MAX_STALLS, margin = CLIMB_MARGIN, targetXZ = null, movements = null, log = () => {} } = {}) {
  const start = bot?.entity?.position?.y
  if (!needsClimb(bot, targetY, margin) || !bot.pathfinder?.goto) return { ok: true, climbed: 0, y: start }
  const previous = bot.pathfinder.movements
  const previousThink = bot.pathfinder.thinkTimeout
  bot.pathfinder.thinkTimeout = Math.min(Number(previousThink) || 10000, 1500)
  const activeMovements = movements || climbMovements(bot)
  bot.pathfinder.setMovements(activeMovements)
  log(`[subir] de y=${Math.floor(start)} até perto de y=${Math.floor(targetY)}`)
  let stalls = 0
  try {
    while (!isCancelled() && needsClimb(bot, targetY, margin) && stalls < maxStalls) {
      const before = bot.entity.position.y
      const nextY = Math.min(Math.floor(before) + step, Math.floor(targetY))
      log(`[subir] tentativa GoalY=${nextY} (atual ${Math.floor(before)}, timeout ${stepTimeoutMs}ms)`)
      await stepTo(bot, nextY, stepTimeoutMs)
      log(`[subir] após tentativa: y=${Math.floor(bot.entity.position.y)}`)
      if (bot.entity.position.y < before + 1) stalls++
      else stalls = 0
    }
  } finally {
    if (previous) bot.pathfinder.setMovements(previous)
    if (previousThink !== undefined) bot.pathfinder.thinkTimeout = previousThink
  }
  const y = bot.entity.position.y
  if (!needsClimb(bot, targetY, margin)) return { ok: true, climbed: Math.max(0, Math.round(y - start)), y }
  if (isCancelled()) {
    log('[subir] interrompido antes da escada manual (cancelado)')
    return { ok: false, climbed: Math.max(0, Math.round(y - start)), y }
  }

  log('[subir] pathfinder empacou; tentando escada manual')
  const beforeManual = bot.entity.position.y
  const stairs = await stairOut(bot, targetY, { isCancelled, maxStalls, movements: activeMovements, log })
  return {
    ...stairs,
    climbed: Math.round((beforeManual - start) + stairs.climbed),
    y: bot.entity.position.y
  }
}

module.exports = { climbOut, stairOut, swimOut, needsClimb, climbMovements, CLIMB_STEP, CLIMB_MARGIN }
