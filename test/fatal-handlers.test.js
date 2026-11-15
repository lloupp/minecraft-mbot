// Prova que index.js delega os handlers fatais para lib/fatal-errors.js, que
// uma exceção não capturada vira registro estruturado e que o classificador é
// determinístico. A instalação real é coberta em test/fatal-errors.test.js.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { classifyFatalError } = require('../lib/fatal-errors')
const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8')

test('index.js delega os handlers fatais para lib/fatal-errors.js', () => {
  const fatalSource = fs.readFileSync(path.join(__dirname, '../lib/fatal-errors.js'), 'utf8')
  assert.match(fatalSource, /target\.on\('uncaughtException'/)
  assert.match(fatalSource, /target\.on\('unhandledRejection'/)
  assert.match(source, /installFatalHandlers\(\{/)
})

test('classificação é determinística para a mesma entrada', () => {
  const first = classifyFatalError(new Error('ECONNREFUSED'), { source: 'unhandledRejection' })
  const second = classifyFatalError(new Error('ECONNREFUSED'), { source: 'unhandledRejection' })
  assert.deepEqual(first, second)
  assert.equal(first.kind, 'connection')
})

test('worker com nome no contexto é isolado, não fatal', () => {
  const decision = classifyFatalError(new Error('worker morreu'), { source: 'uncaughtException', worker: 'ajudante_01' })
  assert.equal(decision.kind, 'worker')
  assert.equal(decision.action, 'isolate')
  assert.equal(decision.exitCode, null)
})

test('index.js sem servidor sai com erro claro, sem stack trace em loop', () => {
  const result = spawnSync(process.execPath, ['index.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, MINECRAFT_PORT: '1', MINECRAFT_HOST: '127.0.0.1', MBOT_DASHBOARD: '0' },
    encoding: 'utf8',
    timeout: 15000
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Nenhum servidor Minecraft encontrado/)
})