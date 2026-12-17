// Prova ponta a ponta do SupervisorPolicy: 4 quedas rápidas contra um servidor
// desligado não viram loop eterno. O policy é dirigido aqui (sem spawn) para
// não depender de socket/TCP neste ambiente.
const test = require('node:test')
const assert = require('node:assert/strict')
const { SupervisorPolicy } = require('../lib/supervisor-policy')

const fast = { code: 1, aliveSeconds: 1 }

test('supervisor: quedas rápidas viram espera, não loop eterno', async () => {
  const policy = new SupervisorPolicy({
    baseDelayMs: 1,
    maxDelayMs: 4,
    fastFailSeconds: 60,
    maxFastFailures: 4,
    waitIntervalMs: 1,
    maxWaitMs: 1,
    probe: async () => false,
    now: (() => { let t = 0; return () => (t += 1000) })()
  })

  for (let i = 0; i < 3; i++) {
    assert.equal(policy.onExit(fast).action, 'restart')
  }
  assert.equal(policy.onExit(fast).action, 'wait_server')
  assert.equal(policy.isWaiting(), true)

  const result = await policy.waitForServer()
  assert.equal(result, 'timeout')
  // waitForServer não zera o breaker ao desistir: quem decide é o supervisor.
  assert.equal(policy.isWaiting(), true)
})

test('supervisor: servidor que volta libera o bot sem encerrar', async () => {
  const policy = new SupervisorPolicy({
    maxFastFailures: 2,
    waitIntervalMs: 1,
    probe: (() => { let n = 0; return async () => ++n >= 2 })(),
    now: (() => { let t = 0; return () => (t += 1000) })()
  })
  policy.onExit(fast)
  policy.onExit(fast)
  assert.equal(policy.isWaiting(), true)
  assert.equal(await policy.waitForServer(), 'up')
  assert.equal(policy.isWaiting(), false)
})

test('supervisor: processo estável zera o contador e fecha o breaker', () => {
  const policy = new SupervisorPolicy({ maxFastFailures: 2 })
  policy.onExit(fast)
  policy.onExit(fast)
  assert.equal(policy.isWaiting(), true)
  policy.onStable()
  assert.equal(policy.isWaiting(), false)
  assert.equal(policy.state.fastFailures, 0)
})