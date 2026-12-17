const test = require('node:test')
const assert = require('node:assert/strict')
const { climbOut, stairOut, swimOut, needsClimb } = require('../lib/climb')
const { Vec3 } = require('vec3')

// Bot fake: cada goto(GoalY) sobe até o alvo, ou até `ceiling` (teto que não cede).
function fakeBot(y, { ceiling = Infinity } = {}) {
  const goals = []
  const moves = []
  const bot = {
    entity: { position: { x: 0, y, z: 0 } },
    registry: { blocksByName: {}, itemsByName: {}, blocksArray: [] },
    pathfinder: {
      movements: 'trabalho',
      setMovements: (m) => moves.push(m),
      setGoal: () => {},
      goto: async (goal) => { goals.push(goal.y); bot.entity.position.y = Math.min(goal.y, ceiling) }
    }
  }
  return { bot, goals, moves }
}

test('só sobe quando o destino está bem acima', () => {
  assert.equal(needsClimb({ entity: { position: { y: 60 } } }, 65), false)
  assert.equal(needsClimb({ entity: { position: { y: -26 } } }, 65), true)
})

test('sobe em trechos de 12 até perto do destino e devolve os movimentos de antes', async () => {
  const { bot, goals, moves } = fakeBot(-26)
  const r = await climbOut(bot, 65, { movements: 'escalada' })
  assert.equal(r.ok, true)
  assert.deepEqual(goals, [-14, -2, 10, 22, 34, 46, 58])
  assert.ok(bot.entity.position.y >= 55)
  assert.deepEqual(moves, ['escalada', 'trabalho'])
})

test('para depois de empacar sem subir', async () => {
  const { bot, goals } = fakeBot(-26, { ceiling: -20 })
  const r = await climbOut(bot, 65, { movements: 'escalada', maxStalls: 2 })
  assert.equal(r.ok, false)
  assert.equal(r.climbed, 6)
  assert.equal(goals.length, 3)
})

test('respeita cancelamento', async () => {
  const { bot, goals } = fakeBot(-26)
  let n = 0
  await climbOut(bot, 65, { movements: 'escalada', isCancelled: () => n++ >= 1 })
  assert.equal(goals.length, 1)
})


function stairBot(startY, { validDirs = [[1, 0]], steps = 6, overrides = {}, withBlocks = false } = {}) {
  const blocks = new Map()
  const key = (p) => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`
  const set = (x, y, z) => blocks.set(`${x},${y},${z}`, {
    name: 'stone', position: new Vec3(x, y, z), boundingBox: 'block'
  })
  for (const [dx, dz] of validDirs) {
    for (let i = 1; i <= steps; i++) {
      set(dx * i, startY + i - 1, dz * i) // apoio = degrau
      set(dx * i, startY + i, dz * i)     // cabeça
      set(dx * i, startY + i + 1, dz * i) // teto
    }
  }
  for (const [key, name] of Object.entries(overrides)) {
    const [x, y, z] = key.split(',').map(Number)
    blocks.set(key, { name, position: new Vec3(x, y, z), boundingBox: 'block' })
  }
  const bot = {
    health: 20,
    entity: { position: { x: 0.5, y: startY, z: 0.5 } },
    registry: { blocksByName: {}, itemsByName: {}, blocksArray: [] },
    blockAt(pos) { return blocks.get(key(pos)) || { name: 'air', boundingBox: 'empty' } },
    inventory: { items: () => withBlocks ? [{ name: 'cobblestone', type: 1, count: 64 }] : [] },
    canDigBlock: () => true,
    dig: async (block) => { blocks.delete(key(block.position)) },
    equip: async () => {},
    placeBlock: async (reference, face) => {
      const target = reference.position.plus(face)
      set(target.x, target.y, target.z)
      const current = bot.entity.position
      if (target.x === Math.floor(current.x) && target.y === Math.floor(current.y) && target.z === Math.floor(current.z)) {
        bot.entity.position.y = target.y + 1
      }
    },
    lookAt: async () => {},
    setControlState() {},
    clearControlStates() {},
    pathfinder: {
      movements: 'trabalho',
      setMovements() {},
      setGoal() {},
      goto: async (goal) => {
        const current = bot.entity.position
        if (blocks.has(key({ x: current.x, y: current.y + 2, z: current.z }))) throw new Error('roof')
        bot.entity.position = { x: goal.x, y: goal.y, z: goal.z }
      }
    }
  }
  return bot
}

test('escada manual cava só o espaço da cabeça e sobe até perto do alvo', async () => {
  const bot = stairBot(0, { steps: 5 })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.equal(result.steps, 4)
  assert.equal(bot.entity.position.y, 4)
})

test('escada manual escolhe outra direção quando a primeira está fechada', async () => {
  const bot = stairBot(0, { validDirs: [[-1, 0]], steps: 5 })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.ok(bot.entity.position.x < 0)
})

test('escada manual desiste sem direção segura', async () => {
  const bot = stairBot(0, { validDirs: [] })
  const result = await stairOut(bot, 20, { movements: 'escalada' })
  assert.equal(result.ok, false)
  assert.equal(result.steps, 0)
  assert.equal(bot.entity.position.y, 0)
})

test('escada manual respeita cancelamento', async () => {
  const bot = stairBot(0)
  const result = await stairOut(bot, 6, {
    movements: 'escalada',
    isCancelled: () => bot.entity.position.y >= 1
  })
  assert.equal(result.steps, 1)
})

test('climbOut cai para a escada manual quando o pathfinder não sobe', async () => {
  const bot = stairBot(0, { steps: 20 })
  const originalGoto = bot.pathfinder.goto
  bot.pathfinder.goto = async (goal) => {
    if (goal.rangeSq != null) return originalGoto(goal) // GoalNear: sobe o degrau
    throw new Error('No path to the goal!')          // GoalY: empaca
  }
  const result = await climbOut(bot, 20, { movements: 'escalada', stepTimeoutMs: 10, maxStalls: 2 })
  assert.equal(result.ok, true)
  assert.equal(result.steps, 18)
  assert.equal(bot.entity.position.y, 18)
})


test('escada manual evita apoio de lava e usa outra direção', async () => {
  const bot = stairBot(0, { validDirs: [[1, 0], [-1, 0]], steps: 5, overrides: { '1,0,0': 'lava' } })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.ok(bot.entity.position.x < 0)
})

test('escada manual evita direção com bloco que cai acima', async () => {
  const bot = stairBot(0, { validDirs: [[1, 0], [-1, 0]], steps: 5, overrides: { '1,3,0': 'sand' } })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.ok(bot.entity.position.x < 0)
})

test('escada manual evita direção com bedrock no espaço da cabeça', async () => {
  const bot = stairBot(0, { validDirs: [[1, 0], [-1, 0]], steps: 5, overrides: { '1,1,0': 'bedrock' } })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.ok(bot.entity.position.x < 0)
})

test('escada manual para se o bot entra em bloco perigoso', async () => {
  const bot = stairBot(0, { steps: 5 })
  bot.blockAt = () => ({ name: 'lava', boundingBox: 'block' })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, false)
  assert.equal(result.steps, 0)
})


test('escada manual cria apoio na água com pedra do inventário', async () => {
  const bot = stairBot(0, {
    validDirs: [[1, 0]], steps: 5, withBlocks: true,
    overrides: {
      '0,0,0': 'cobblestone',
      '1,0,0': 'water', '1,1,0': 'water', '1,2,0': 'water'
    }
  })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.ok(bot.entity.position.x > 0)
  assert.ok(bot.entity.position.y > 0)
})


test('escada manual limpa o teto baixo antes de pular', async () => {
  const bot = stairBot(0, {
    steps: 5, withBlocks: true,
    overrides: {
      '0,0,0': 'cobblestone', '0,2,0': 'stone',
      '1,0,0': 'water', '1,1,0': 'water', '1,2,0': 'water'
    }
  })
  const result = await stairOut(bot, 6, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.ok(bot.entity.position.y > 0)
})


test('escada manual sobe no próprio poço quando não há parede adjacente', async () => {
  const bot = stairBot(0, {
    validDirs: [], steps: 0, withBlocks: true,
    overrides: {
      '0,-1,0': 'cobblestone',
      '0,0,0': 'water', '0,1,0': 'water', '0,2,0': 'water',
      '1,0,0': 'water', '1,1,0': 'stone', '1,2,0': 'water', '1,3,0': 'air'
    }
  })
  const result = await stairOut(bot, 4, { movements: 'escalada' })
  assert.equal(result.ok, true)
  assert.equal(result.steps, 2) // um bloco no poço + um degrau lateral
  assert.ok(bot.entity.position.x > 0)
  assert.equal(bot.entity.position.y, 2)
})


function waterBot(startY, overrides = {}) {
  const blocks = new Map()
  const key = (p) => `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`
  for (let i = 1; i <= 10; i++) blocks.set(`0,${startY + i},0`, { name: 'stone', position: new Vec3(0, startY + i, 0), boundingBox: 'block' })
  for (const [key, name] of Object.entries(overrides)) {
    const [x, y, z] = key.split(',').map(Number)
    blocks.set(key, { name, position: new Vec3(x, y, z), boundingBox: 'block' })
  }
  const bot = {
    health: 20,
    entity: { position: { x: 0.5, y: startY, z: 0.5 } },
    blockAt(pos) {
      const p = bot.entity.position
      if (Math.floor(pos.x) === Math.floor(p.x) && Math.floor(pos.y) === Math.floor(p.y) && Math.floor(pos.z) === Math.floor(p.z)) {
        return { name: 'water', boundingBox: 'empty' }
      }
      return blocks.get(key(pos)) || { name: 'air', boundingBox: 'empty' }
    },
    canDigBlock: () => true,
    dig: async (block) => { blocks.delete(key(block.position)) },
    lookAtCalls: [],
    controls: [],
    lookAt: async (target) => { bot.lookAtCalls.push(target) },
    setControlState(name, value) {
      bot.controls.push([name, value])
      if (name === 'jump' && value) bot.entity.position.y += 1.1
    },
    clearControlStates() {}
  }
  return bot
}

test('nado sobe cavando acima em vez de exigir apoio', async () => {
  const bot = waterBot(0)
  const result = await swimOut(bot, 6)
  assert.equal(result.ok, true)
  assert.ok(result.steps > 0)
  assert.ok(bot.entity.position.y >= 4)
})

test('nado avança na direção da base para sair da coluna d’água', async () => {
  const bot = waterBot(0)
  await swimOut(bot, 6, { targetXZ: { x: 10, z: 0 } })
  assert.ok(bot.lookAtCalls.length > 0)
  assert.ok(bot.controls.some(([name, value]) => name === 'forward' && value === true))
})

test('nado para quando há lava acima', async () => {
  const bot = waterBot(0, { '0,2,0': 'lava' })
  const result = await swimOut(bot, 6)
  assert.equal(result.ok, false)
  assert.equal(result.steps, 0)
})
