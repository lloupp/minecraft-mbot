const test = require('node:test')
const assert = require('node:assert/strict')
const { PathFailureLedger } = require('../core/PathFailureLedger')

test('PATH_FAILED vira decisão: tentar, trocar de alvo, marcar inalcançável', () => {
  const ledger = new PathFailureLedger({ maxAttempts: 3, ttlMs: 60000, now: () => 1000 })
  const key = ledger.key('gather', 'minerador:ferro')
  assert.equal(ledger.decisionFor(key), 'try_target')
  assert.equal(ledger.record(key, { at: 1000 }).decision, 'retry_target')
  assert.equal(ledger.record(key, { at: 2000, alternateTargetCandidateObserved: true }).decision, 'switch_target')
  const third = ledger.record(key, { at: 3000 })
  assert.equal(third.blocked, true)
  assert.equal(third.decision, 'mark_unreachable')
  assert.equal(ledger.isBlocked(key, 30000), true)
  assert.equal(ledger.isBlocked(key, 70000), false)
})

test('TTL expira e a chave volta a ser tentável', () => {
  let now = 0
  const ledger = new PathFailureLedger({ maxAttempts: 1, ttlMs: 1000, now: () => now })
  const key = ledger.key('storage', { x: 1, y: 2, z: 3 })
  ledger.record(key)
  assert.equal(ledger.isBlocked(key), true)
  now = 1001
  assert.equal(ledger.isBlocked(key), false)
  assert.equal(ledger.decisionFor(key), 'give_up')
})

test('sucesso limpa o histórico da chave', () => {
  const ledger = new PathFailureLedger({ maxAttempts: 2 })
  const key = ledger.key('gather', 'lenhador:madeira')
  ledger.record(key)
  ledger.record(key)
  ledger.clear(key)
  assert.equal(ledger.get(key), null)
  assert.equal(ledger.decisionFor(key), 'try_target')
})

test('snapshot/restore preserva tentativas e bloqueio entre processos', () => {
  const source = new PathFailureLedger({ maxAttempts: 2, ttlMs: 60000 })
  const key = source.key('storage', { x: 10, y: 64, z: -2 })
  source.record(key)
  source.record(key)
  const snapshot = JSON.parse(JSON.stringify(source.snapshot()))

  const target = new PathFailureLedger()
  target.restore(snapshot)
  assert.equal(target.isBlocked(key), true)
  assert.equal(target.get(key).attempts, 2)
})

test('prune remove bloqueios expirados', () => {
  let now = 0
  const ledger = new PathFailureLedger({ maxAttempts: 1, ttlMs: 1000, now: () => now })
  const key = ledger.key('storage', { x: 0, y: 0, z: 0 })
  ledger.record(key)
  now = 2000
  assert.equal(ledger.prune(), 1)
  assert.equal(ledger.get(key), null)
})

test('resumo expõe o que está bloqueado para o painel', () => {
  const ledger = new PathFailureLedger({ maxAttempts: 1, ttlMs: 60000 })
  ledger.record(ledger.key('storage', { x: 1, y: 2, z: 3 }))
  assert.deepEqual(ledger.summary(), { tracked: 1, blocked: 1, maxAttempts: 1, ttlMs: 60000 })
})