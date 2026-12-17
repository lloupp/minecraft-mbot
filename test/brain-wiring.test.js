const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8')

test('index.js carrega o cérebro e expõe !cerebro', () => {
  assert.match(source, /require\('\.\/lib\/brain'\)/)
  assert.match(source, /case '!cerebro'/)
  assert.match(source, /brainEnabled = true/)
})

test('o laço principal entrega decisões ao cérebro antes da rotina', () => {
  const brainAt = source.indexOf('if (brainEnabled) {')
  const routineAt = source.indexOf('if (routineEnabled) {')
  assert.ok(brainAt > 0 && routineAt > brainAt)
  assert.match(source.slice(brainAt, brainAt + 100), /brainStep\(\)/)
})

test('cérebro, rotina e autonomia são mutuamente exclusivos', () => {
  const routine = source.slice(source.indexOf("case '!rotina'"), source.indexOf("case '!autonomo'"))
  assert.match(routine, /brainEnabled = false/)
  const autonomy = source.slice(source.indexOf("case '!autonomo'"), source.indexOf("case '!metas'"))
  assert.match(autonomy, /brainEnabled = false/)
})

test('comandos explícitos do dono desligam o cérebro', () => {
  for (const command of ['!ficar', '!cancelar', '!seguir']) {
    const start = source.indexOf(`case '${command}'`)
    assert.ok(start > 0)
    assert.match(source.slice(start, start + 400), /brainEnabled = false/)
  }
})

test('cérebro aparece no painel e evita depósito automático concorrente', () => {
  assert.match(source, /brain: brainEnabled \? brain\.status\(\) : null/)
  assert.match(source, /if \(routineEnabled \|\| brainEnabled\) return/)
})

test('estado do cérebro é persistido e restaurado no startup', () => {
  assert.match(source, /brain: Boolean\(brainEnabled\)/)
  assert.match(source, /Boolean\(savedState\.brain\)/)
  assert.match(source, /MBOT_BRAIN === '1'/)
  assert.match(source, /brainState: brain\.exportState\(\)/)
  assert.match(source, /brain\.restoreState\(savedState\.brainState\)/)
})

test('watchdog muda de atividade após inatividade', () => {
  assert.match(source, /function brainWatchdog/)
  assert.match(source, /nudgeAfter\(now, brainLastProgress, brainLastMove\)/)
})

test('resgate do cérebro usa climbOut e confirma a chegada à base', () => {
  const start = source.indexOf('  function brainRescue()')
  const end = source.indexOf('  function brainStep()', start)
  const block = source.slice(start, end)
  assert.match(block, /climb\.climbOut/)
  assert.match(block, /goToPoint/)
  assert.match(block, /brain\.failed\('rescue'/)
})

test('logística usa o baú como âncora para não oscilar entre base e estoque', () => {
  assert.match(source, /function routineLogisticsInfo/)
  assert.match(source, /base: routineLogisticsInfo\(\)/)
  assert.match(source, /storageBlocked: !context\.canDeposit/)
})
