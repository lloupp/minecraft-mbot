const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { StateStore } = require('../core/StateStore')

test('estado novo mantém o cérebro desligado por padrão', () => {
  const store = new StateStore('/tmp/opencode/nao-existe-brain-state.json')
  assert.equal(store.defaults().brain, false)
})

test('cérebro ligado sobrevive a save/load do StateStore', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbot-brain-'))
  const file = path.join(dir, 'state.json')
  try {
    const store = new StateStore(file)
    await store.save({ version: 1, brain: true, companionAuto: false })
    const loaded = await new StateStore(file).load()
    assert.equal(loaded.brain, true)
    assert.equal(loaded.companionAuto, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
