const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8')
const START = source.indexOf('  async function runTask(')
assert.ok(START > 0, 'runTask declaration must exist')
const END = source.indexOf('  function autonomyStep()', START)
assert.ok(END > START, 'autonomyStep boundary must follow runTask')
const SLICE = source.slice(START, END)

function harness({ cargo = [] } = {}) {
  const bot = {
    username: 'main_bot',
    entity: { position: { x: 0, y: 64, z: 0 } },
    inventory: { items: () => cargo },
    chat: () => {},
    pathfinder: {
      goal: null,
      movements: null,
      setMovements(m) { this.movements = m },
      setGoal(goal) { this.goal = goal }
    }
  }
  const context = vm.createContext({
    mode: 'ficar',
    taskId: 0,
    taskName: null,
    taskResumeMode: 'seguir',
    autonomous: false,
    workMoves: {},
    followed: 0,
    console: { log() {} },
    pathGuard: require('../lib/path-guard'),
    bot,
    storage: { reserveFor: () => 0, configured: () => true, depositCargo: async () => ({}) },
    autoStorage: async () => {}
  })
  vm.runInContext(`function cancelTask() { taskId++; taskName = null; bot.pathfinder.setGoal(null) }
    function follow() { followed++ }
    ${SLICE}`, context)
  return context
}

// Server restart / process kill mid-task: the failure must stay visible in the
// task log and the cargo must still be deposited, because the inventory is the
// only evidence that survives the crash. It must not be silently dropped.
test('runTask keeps a crashed task visible and still deposits cargo', async () => {
  const h = harness({ cargo: [{ name: 'stone', count: 3 }] })
  let depositCalls = 0
  let deposited = null
  h.storage.depositCargo = async () => { depositCalls++; deposited = { stone: 3 }; return deposited }
  await h.runTask('coletar', async () => { throw new Error('simulated crash') })
  assert.equal(depositCalls, 1)
  assert.deepEqual(deposited, { stone: 3 })
  assert.equal(h.mode, 'ficar')
})

// Worker kick: the task was cancelled externally; no deposit, and the task
// name is cleared so the dashboard does not show a ghost task.
test('runTask skips deposit when the task was cancelled', async () => {
  const h = harness({ cargo: [{ name: 'coal', count: 4 }] })
  let depositCalls = 0
  h.storage.depositCargo = async () => { depositCalls++; return { coal: 4 } }
  await h.runTask('minerar', async () => { h.cancelTask() })
  assert.equal(depositCalls, 0)
  assert.equal(h.taskName, null)
})

// Full chest: the deposit throws; the task must not be retried in a loop and
// the orchestrator must stay in its previous mode instead of following.
test('runTask does not re-run a task after deposit fails', async () => {
  const h = harness({ cargo: [{ name: 'gravel', count: 2 }] })
  let runs = 0
  h.storage.depositCargo = async () => { throw new Error('baús cheios') }
  await h.runTask('depositar', async () => { runs++ })
  assert.equal(runs, 1)
  assert.equal(h.followed, 0)
})

// Chunk unload / bot kicked: no cargo to deposit, but the task must not end
// up following the owner after the task is over.
test('runTask stops following when the task was the last one', async () => {
  const h = harness({})
  await h.runTask('patrulhar', async () => {})
  assert.equal(h.followed, 0)
  assert.equal(h.mode, 'ficar')
})

// Overlapping tasks: the first task must not deposit after the second one has
// taken over (double delivery is the failure mode to avoid).
test('runTask skips deposit when a new task took over', async () => {
  const h = harness({ cargo: [{ name: 'oak_log', count: 1 }] })
  let depositCalls = 0
  h.storage.depositCargo = async () => { depositCalls++; return { oak_log: 1 } }
  await h.runTask('primeira', async () => { await h.runTask('segunda', async () => {}) })
  assert.equal(depositCalls, 1)
})