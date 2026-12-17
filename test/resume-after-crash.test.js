// Estado precisa sobreviver a: queda do processo, queda de conexão e reinício
// do servidor. Este teste prova o snapshot/restore do que o bot guarda, sem
// depender do Minecraft.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { StateStore } = require('../core/StateStore')
const { PathFailureLedger } = require('../core/PathFailureLedger')
const resumeTask = require('../lib/resume-task')

test('estado sobrevive a queda de processo: snapshot -> restore -> mesmo conteúdo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbot-state-'))
  const file = path.join(dir, 'state.json')
  try {
    const store = new StateStore(file)
    const pathFailures = new PathFailureLedger({ maxAttempts: 2, ttlMs: 60000 })
    const key = pathFailures.key('storage', { x: 100, y: 64, z: 100 })
    pathFailures.record(key, { code: 'PATH_FAILED' })
    await store.save({
      home: null,
      homeDimension: null,
      storage: { x: 1, y: 64, z: 2 },
      storageExtras: [{ x: 3, y: 64, z: 4, name: 'barrel' }],
      waypoints: { base: { position: { x: 1, y: 64, z: 2 }, dimension: 'minecraft:overworld' } },
      workers: { minerador: 2 },
      project: null,
      animalTargets: { vaca: 4 },
      requests: [],
      pathFailures: pathFailures.snapshot(),
      resumeTask: resumeTask.record({ kind: 'minerios', target: 8, helpers: 2 }),
      deliveryChest: { x: 9, y: 64, z: 9 }
    })

    // Processo novo: carrega do disco.
    const reloaded = new StateStore(file)
    const loaded = await reloaded.load()
    assert.equal(reloaded.lastLoadError, null)
    assert.deepEqual(loaded.storage, { x: 1, y: 64, z: 2 })
    assert.equal(loaded.workers.minerador, 2)
    assert.equal(loaded.resumeTask.kind, 'minerios')
    assert.equal(loaded.pathFailures.entries[key].attempts, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('estado inválido é preservado e o salvamento é bloqueado (sem perda silenciosa)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbot-state-'))
  const file = path.join(dir, 'state.json')
  try {
    fs.writeFileSync(file, '{ isso não é json', 'utf8')
    const store = new StateStore(file)
    await store.load()
    assert.ok(store.lastLoadError instanceof SyntaxError)
    await assert.rejects(store.save({ version: 1 }), (err) => err.code === 'STATE_RECOVERY_REQUIRED')
    assert.equal(fs.readFileSync(file, 'utf8'), '{ isso não é json')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('resume-task só retoma tarefas explícitas, dentro do prazo e sem jogador dormindo', () => {
  const now = Date.now()
  const fresh = resumeTask.record({ kind: 'lapis', target: 16 }, now)
  assert.equal(resumeTask.pending(fresh).kind, 'lapis')
  assert.equal(resumeTask.canResume(fresh, { at: now }).ok, true)
  assert.equal(resumeTask.canResume(fresh, { at: now + resumeTask.MAX_AGE_MS + 1 }).ok, false)
  assert.equal(resumeTask.canResume(fresh, { at: now, sleeping: ['eduardo'] }).keep, true)
  assert.equal(resumeTask.pending({ kind: 'autonomia' }), null)
  assert.equal(resumeTask.retryDelay(1), resumeTask.RETRY_BASE_MS)
  assert.equal(resumeTask.retryDelay(100), resumeTask.RETRY_CAP_MS)
})

test('path-failure sobrevive a queda e não repete o mesmo caminho para sempre', () => {
  let clock = 0
  const ledger = new PathFailureLedger({ maxAttempts: 2, ttlMs: 60000, now: () => (clock += 1000) })
  const key = ledger.key('storage', { x: 1, y: 64, z: 1 })
  assert.equal(ledger.decisionFor(key), 'try_target')
  assert.equal(ledger.record(key, { code: 'PATH_FAILED' }).decision, 'retry_target')
  assert.equal(ledger.record(key, { code: 'PATH_FAILED' }).decision, 'mark_unreachable')
  const snapshot = ledger.snapshot()

  // Reinício: o registro volta do snapshot e continua bloqueado.
  const restored = new PathFailureLedger({ maxAttempts: 2, ttlMs: 60000, now: () => clock })
  restored.restore(snapshot)
  assert.equal(restored.get(key).attempts, 2)
  assert.equal(restored.isBlocked(key, clock), true)
  // O TTL expira: a chave volta a ser tentável, sem repetir para sempre.
  clock += 120000
  assert.equal(restored.prune(clock), 1)
  assert.equal(restored.decisionFor(key), 'try_target')
})