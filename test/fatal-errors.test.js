const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { classifyFatalError, fatalRecord, installFatalHandlers } = require('../lib/fatal-errors')

test('queda de conexão encerra para o supervisor reconectar', () => {
  const decision = classifyFatalError(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), { source: 'uncaughtException' })
  assert.equal(decision.kind, 'connection')
  assert.equal(decision.action, 'exit')
  assert.equal(decision.exitCode, 1)
})

test('erro de worker é isolado, sem derrubar o orquestrador', () => {
  const decision = classifyFatalError(new Error('worker assertion failed'), { source: 'uncaughtException', worker: 'minerador_01' })
  assert.equal(decision.kind, 'worker')
  assert.equal(decision.action, 'isolate')
  assert.equal(decision.exitCode, null)
})

test('exceção desconhecida encerra; rejeição desconhecida continua', () => {
  assert.equal(classifyFatalError(new Error('boom'), { source: 'uncaughtException' }).action, 'exit')
  assert.equal(classifyFatalError(new Error('boom'), { source: 'unhandledRejection' }).action, 'continue')
})

test('falta de memória e asserção são fatais com código 70', () => {
  assert.equal(classifyFatalError(new RangeError('Invalid array length'), { source: 'uncaughtException' }).exitCode, 70)
  assert.equal(classifyFatalError(Object.assign(new Error('assert'), { name: 'AssertionError' }), { source: 'uncaughtException' }).exitCode, 70)
})

test('installFatalHandlers registra e decide sem esconder a falha', async () => {
  const target = new EventEmitter()
  const logs = []
  const classified = []
  const exits = []
  installFatalHandlers({
    target,
    log: (record) => logs.push(record),
    onClassified: (record) => classified.push(record),
    exit: (code) => exits.push(code)
  })
  target.emit('unhandledRejection', new Error('rejeição tratável'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(logs.length, 1)
  assert.equal(logs[0].type, 'fatal_error')
  assert.equal(classified.length, 1)
  assert.equal(exits.length, 0)

  target.emit('uncaughtException', Object.assign(new Error('conexão caiu'), { code: 'ECONNRESET' }))
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(logs.length, 2)
  assert.equal(exits.at(-1), 1)
})

test('fatalRecord inclui proveniência, stack truncada e worker', () => {
  const record = fatalRecord(new Error('worker caiu'), { source: 'uncaughtException', worker: 'lenhador_01' })
  assert.equal(record.type, 'fatal_error')
  assert.equal(record.worker, 'lenhador_01')
  assert.equal(record.kind, 'worker')
  assert.ok(record.time)
})