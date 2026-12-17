const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8')

test('index.js carrega a política da rotina', () => {
  assert.match(source, /require\('\.\/lib\/routine'\)/)
})

test('!rotina liga, desliga e mostra status', () => {
  assert.match(source, /case '!rotina'/)
  assert.match(source, /routineEnabled = true/)
  assert.match(source, /Rotina desligada\. Voltando a te seguir\./)
})

test('o laço principal executa a rotina e não a sobrepõe com !autonomo', () => {
  assert.match(source, /if \(routineEnabled\) \{\s*routineStep\(\)/)
  assert.match(source, /autonomyStep\(\{ autoDeposit: false \}\)/)
  assert.match(source, /if \(routineEnabled \|\| brainEnabled\) return/)
  const autonomo = source.slice(source.indexOf("case '!autonomo'"), source.indexOf("case '!metas'"))
  assert.match(autonomo, /routineEnabled = false/)
})

test('comandos explícitos do dono desligam a rotina', () => {
  for (const command of ['!ficar', '!cancelar', '!seguir']) {
    const start = source.indexOf(`case '${command}'`)
    assert.ok(start > 0, `case ${command} must exist`)
    const block = source.slice(start, start + 400)
    assert.match(block, /routineEnabled = false/, `${command} must stop the routine`)
  }
})
