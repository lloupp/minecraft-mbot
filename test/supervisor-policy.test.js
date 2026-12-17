const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { SupervisorPolicy } = require('../lib/supervisor-policy')

const fast = { code: 1, aliveSeconds: 1 }

test('4 quedas rápidas seguidas abrem o circuit breaker', () => {
  const policy = new SupervisorPolicy({ baseDelayMs: 1000, maxFastFailures: 4 })
  const decisions = []
  for (let i = 0; i < 3; i++) decisions.push(policy.onExit(fast))
  assert.ok(decisions.every((d) => d.action === 'restart'))
  assert.equal(decisions[0].delayMs, 1000)
  assert.equal(decisions[1].delayMs, 2000)
  assert.equal(decisions[2].delayMs, 4000)
  const opened = policy.onExit(fast)
  assert.equal(opened.action, 'wait_server')
  assert.equal(policy.isWaiting(), true)
})

test('processo que fica de pé não conta como queda rápida', () => {
  const policy = new SupervisorPolicy({ baseDelayMs: 1000, maxFastFailures: 2 })
  policy.onExit(fast)
  policy.onExit(fast)
  const decision = policy.onExit({ code: 1, aliveSeconds: 120 })
  assert.equal(decision.action, 'restart')
  assert.equal(decision.fastFailures, 0)
  assert.equal(policy.isWaiting(), false)
})

test('estado de espera é persistido e recarregado', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbot-sup-'))
  const stateFile = path.join(dir, 'state.json')
  const first = new SupervisorPolicy({ stateFile, maxFastFailures: 2 })
  first.onExit(fast)
  first.onExit(fast)
  assert.equal(first.isWaiting(), true)

  const second = new SupervisorPolicy({ stateFile, maxFastFailures: 2 })
  assert.equal(second.isWaiting(), true)
  assert.equal(second.state.fastFailures, 2)
})

test('waitForServer espera o probe e zera o estado ao voltar', async () => {
  let probes = 0
  const policy = new SupervisorPolicy({
    maxFastFailures: 2,
    waitIntervalMs: 5,
    probe: async () => ++probes >= 2,
    now: (() => { let t = 0; return () => (t += 1000) })()
  })
  policy.onExit(fast)
  policy.onExit(fast)
  const result = await policy.waitForServer()
  assert.equal(result, 'up')
  assert.equal(probes, 2)
  assert.equal(policy.isWaiting(), false)
  assert.equal(policy.state.fastFailures, 0)
})

test('waitForServer desiste depois do limite e não fica preso', async () => {
  let now = 0
  const policy = new SupervisorPolicy({
    maxFastFailures: 1,
    waitIntervalMs: 1,
    maxWaitMs: 10,
    probe: async () => false,
    now: () => (now += 5)
  })
  policy.onExit(fast)
  const result = await policy.waitForServer()
  assert.equal(result, 'timeout')
})

test('encerramento normal (code 0) não entra em espera', () => {
  const policy = new SupervisorPolicy({ maxFastFailures: 1 })
  policy.onExit(fast)
  const decision = policy.onExit({ code: 0, aliveSeconds: 1 })
  assert.deepEqual(decision, { action: 'stop', code: 0 })
  assert.equal(policy.isWaiting(), false)
})