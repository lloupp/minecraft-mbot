const test = require('node:test')
const assert = require('node:assert/strict')
const { RequestQueue } = require('../core/RequestQueue')

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('pedido aceita lista de papéis e escolhe o primeiro elegível', async () => {
  const calls = []
  const queue = new RequestQueue({
    persist: async () => {},
    candidates: () => [
      { name: 'construtor_01', role: 'construtor', idle: false, run: async () => { calls.push('construtor'); return { ok: true } } },
      { name: 'fazendeiro_01', role: 'fazendeiro', idle: true, run: async () => { calls.push('fazendeiro'); return { ok: true } } }
    ]
  })
  const request = await queue.enqueue(['construtor', 'fazendeiro'], { type: 'construir_curral', species: 'cow', offset: null })
  assert.deepEqual(request.roles, ['construtor', 'fazendeiro'])
  await queue.dispatch()
  await flush()
  assert.deepEqual(calls, ['fazendeiro'])
  assert.equal(queue.list()[0].worker, 'fazendeiro_01')
  assert.equal(queue.list()[0].status, 'concluido')
})

test('restore aceita pedido antigo só com role e pedido novo com roles', () => {
  const queue = new RequestQueue({ persist: async () => {}, candidates: () => [] })
  queue.restore([
    { id: 'a', role: 'minerador', task: { type: 'coletar_blocos' }, status: 'pendente' },
    { id: 'b', role: 'construtor', roles: ['construtor', 'fazendeiro'], task: { type: 'construir_curral' }, status: 'pendente' }
  ])
  assert.deepEqual(queue.list().map((r) => r.roles), [['minerador'], ['construtor', 'fazendeiro']])
})

test('pedido com papéis inválidos é recusado antes de persistir', async () => {
  let writes = 0
  const queue = new RequestQueue({ persist: async () => { writes++ }, candidates: () => [] })
  await assert.rejects(() => queue.enqueue([], { type: 'construir_casa' }), /pedido inválido/)
  await assert.rejects(() => queue.enqueue(['construtor', ''], { type: 'construir_casa' }), /pedido inválido/)
  assert.equal(writes, 0)
})