const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { BotManager } = require('../core/BotManager')

function fakeBotFactory (created) {
  return async ({ name, role }) => {
    const bot = new EventEmitter()
    bot.username = name
    bot.role = role
    bot.quit = () => bot.emit('end')
    created.push(bot)
    return bot
  }
}

test('worker que cai vira estado e métrica, não desaparece do mapa', async () => {
  const created = []
  const events = []
  const manager = new BotManager({ createBot: fakeBotFactory(created), maxBots: 4, onEvent: (type, payload) => events.push([type, payload]) })
  await manager.create('minerador', 2)
  const before = manager.metrics()
  created[0].emit('end')

  const after = manager.metrics()
  assert.equal(manager.list({ includeOffline: true }).length, 2)
  assert.equal(manager.list().length, 1)
  assert.equal(after.workerLost, before.workerLost + 1)
  assert.equal(after.offline, 1)
  assert.equal(after.lastError, null) // 'end' sem motivo não inventa erro
  assert.deepEqual(manager.rosterCounts(), { minerador: 2 })
  assert.ok(events.some(([type]) => type === 'workerLost'))
})

test('capacity não conta worker desconectado: dá para repor enquanto o roster tenta', async () => {
  const created = []
  const manager = new BotManager({ createBot: fakeBotFactory(created), maxBots: 2, autoRestore: false })
  await manager.create('minerador', 1)
  assert.equal(manager.capacity(), 0)
  created[0].emit('end')
  assert.equal(manager.capacity(), 1)
})

test('autoRestore recria o worker pelo roster enquanto o processo vive', async () => {
  const created = []
  const events = []
  const manager = new BotManager({
    createBot: fakeBotFactory(created),
    maxBots: 4,
    autoRestore: true,
    restoreBaseDelayMs: 10,
    restoreMaxDelayMs: 20,
    onEvent: (type) => events.push(type)
  })
  await manager.create('lenhador', 1)
  const first = created[0]
  first.emit('end')
  await new Promise((resolve) => setTimeout(resolve, 60))

  assert.equal(created.length, 2)
  assert.notEqual(created[1], first)
  assert.equal(manager.get('lenhador_01').bot, created[1])
  const metrics = manager.metrics()
  assert.equal(metrics.reconnects, 1)
  assert.ok(events.includes('workerRestoring'))
  assert.ok(events.includes('workerRecreated'))

  created[1].emit('spawn')
  assert.equal(manager.get('lenhador_01').status, 'ativo')
  assert.equal(manager.get('lenhador_01').restoreAttempts, 0)
  manager.stopAll()
})

test('falhas seguidas na recriação viram falha permanente, sem loop eterno', async () => {
  let attempts = 0
  const manager = new BotManager({
    createBot: async () => { attempts++; throw new Error('servidor fora') },
    maxBots: 4,
    autoRestore: true,
    restoreBaseDelayMs: 10,
    restoreMaxDelayMs: 10,
    maxRestoreAttempts: 2
  })
  // Injeta um worker sem passar por create(): o createBot real falharia.
  const bot = new EventEmitter()
  bot.quit = () => {}
  manager.roster.set('minerador_01', 'minerador')
  manager.workers.set('minerador_01', { name: 'minerador_01', role: 'minerador', bot, status: 'desconectado', failures: 1, restoreAttempts: 0, permanent: false })
  manager._scheduleRestore('minerador_01', 5)
  await new Promise((resolve) => setTimeout(resolve, 120))

  assert.equal(attempts, 2)
  assert.equal(manager.get('minerador_01').permanent, true)
  assert.equal(manager.metrics().permanentFailures, 1)
  manager.stopAll()
})

test('remove() apaga o agendamento e o roster (saída pedida pelo jogador)', async () => {
  const created = []
  const manager = new BotManager({ createBot: fakeBotFactory(created), maxBots: 4, autoRestore: true, restoreBaseDelayMs: 10 })
  await manager.create('minerador', 1)
  created[0].emit('end')
  assert.equal(manager.remove('minerador_01'), true)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(created.length, 1)
  assert.deepEqual(manager.rosterCounts(), {})
})

test('resetWorker reabilita uma falha permanente', async () => {
  const created = []
  const manager = new BotManager({ createBot: fakeBotFactory(created), maxBots: 4, autoRestore: false })
  await manager.create('minerador', 1)
  const worker = manager.get('minerador_01')
  worker.permanent = true
  worker.status = 'falha_permanente'
  assert.equal(manager.resetWorker('minerador_01'), true)
  assert.equal(manager.get('minerador_01').permanent, false)
})