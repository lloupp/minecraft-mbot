const test = require('node:test')
const assert = require('node:assert/strict')
const { StorageManager } = require('../core/StorageManager')

function fakeBot () {
  let gotoCalls = 0
  return {
    gotoCalls: () => gotoCalls,
    pathfinder: {
      movements: { canDig: false },
      goto: async () => { gotoCalls++; return new Promise(() => {}) },
      setGoal: () => {}
    },
    entity: { position: { x: 0, y: 64, z: 0 } }
  }
}

test('PATH_FAILED até o estoque é contado e o trajeto é bloqueado por TTL', async () => {
  const storage = new StorageManager()
  storage.setPosition({ x: 100, y: 64, z: 100 })
  const bot = fakeBot()

  for (let i = 0; i < 3; i++) {
    await assert.rejects(() => storage.goNear(bot, { x: 100, y: 64, z: 100 }, 15), /demorei demais/)
  }
  assert.equal(bot.gotoCalls(), 3)

  const blocked = await assert.rejects(() => storage.goNear(bot, { x: 100, y: 64, z: 100 }, 15), (err) => {
    assert.equal(err.code, 'STORAGE_UNREACHABLE')
    assert.equal(err.decision, 'mark_unreachable')
    return true
  })
  assert.equal(blocked, undefined)
  assert.equal(bot.gotoCalls(), 3, 'não repete o mesmo caminho depois de bloqueado')
  assert.equal(storage.pathFailures.summary().blocked, 1)
})

test('chegada com sucesso limpa a falha anterior', async () => {
  const storage = new StorageManager()
  const bot = fakeBot()
  const key = storage.pathFailures.key('storage', { x: 10, y: 64, z: 10 })
  storage.pathFailures.record(key)
  storage.pathFailures.record(key)
  assert.equal(storage.pathFailures.isBlocked(key), false)

  bot.pathfinder.goto = async () => {}
  await storage.goNear(bot, { x: 10, y: 64, z: 10 }, 50)
  assert.equal(storage.pathFailures.get(key), null)
})

test('estado do registro de falhas sobrevive a reinício (snapshot/restore)', () => {
  const source = new StorageManager()
  const key = source.pathFailures.key('storage', { x: 5, y: 60, z: -5 })
  source.pathFailures.record(key)
  source.pathFailures.record(key)
  source.pathFailures.record(key)
  const snapshot = source.pathFailures.snapshot()

  const target = new StorageManager()
  target.pathFailures.restore(snapshot)
  assert.equal(target.pathFailures.isBlocked(key), true)
})