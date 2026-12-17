const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { PassThrough } = require('node:stream')
const { spawn } = require('node:child_process')
const path = require('node:path')
const { parseToolApiUrl, readTimeouts, createMbotMcp, serveStdio } = require('../lib/mbot-mcp')

const SCRIPT = path.join(__dirname, '..', 'scripts', 'mbot-mcp.js')
const INIT_PARAMS = {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'test', version: '1' }
}
const TOOL_NAMES = [
  'list_workers', 'get_worker_state', 'list_worker_tools', 'stop_worker',
  'eat', 'move_to', 'gather', 'craft', 'deposit', 'withdraw'
]

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function fakeServer(handler = () => {}) {
  const calls = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const call = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8')
      }
      calls.push(call)
      handler(call, res)
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  return {
    port, calls, server,
    close: () => new Promise(resolve => server.close(resolve))
  }
}

function harness(options = {}) {
  const input = new PassThrough()
  const output = new PassThrough()
  const calls = []
  const mcp = createMbotMcp({
    toolApiUrl: options.url || 'http://127.0.0.1:3091',
    readTimeoutMs: options.readTimeoutMs,
    actionTimeoutMs: options.actionTimeoutMs,
    onCall: info => calls.push(info)
  })
  const done = serveStdio({ input, output, mcp })

  let buffer = ''
  const waiting = []
  const ready = []
  output.on('data', chunk => {
    buffer += chunk.toString()
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      const resolve = waiting.shift()
      if (resolve) resolve(line)
      else ready.push(line)
    }
  })
  function nextLine() {
    if (ready.length) return Promise.resolve(ready.shift())
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no output line received')), 5000)
      waiting.push(line => { clearTimeout(timer); resolve(line) })
    })
  }
  async function send(message) {
    input.write(JSON.stringify(message) + '\n')
    const line = await nextLine()
    return line === '' ? null : JSON.parse(line)
  }
  return {
    mcp, calls, send,
    close: async () => { input.end(); await done }
  }
}

function initialize(h, id = 1, params = INIT_PARAMS) {
  return h.send({ jsonrpc: '2.0', id, method: 'initialize', params })
}

function callTool(name, args, id = 2) {
  return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }
}

function textOf(response) {
  assert.equal(response.result.content.length, 1)
  assert.equal(response.result.content[0].type, 'text')
  return response.result.content[0].text
}

async function spawnEntrypoint(env) {
  const child = spawn(process.execPath, [SCRIPT], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk.toString() })
  child.stderr.on('data', chunk => { stderr += chunk.toString() })
  return { child, output: () => ({ stdout, stderr }) }
}

async function waitForStdout(output, timeout = 5000) {
  const started = Date.now()
  while (!output().stdout.includes('\n')) {
    if (Date.now() - started > timeout) throw new Error('entrypoint produced no stdout line')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

test('initialize echoes version, lists exactly ten tools and ignores notifications', async t => {
  const h = harness()
  t.after(() => h.close())

  const response = await initialize(h)
  assert.equal(response.id, 1)
  assert.equal(response.result.protocolVersion, '2025-06-18')
  assert.equal(response.result.serverInfo.name, 'minecraft-mbot')
  assert.equal(response.result.serverInfo.version, '1.0.0')
  assert.equal(response.result.capabilities.tools.listChanged, false)
  assert.equal(typeof response.result.instructions, 'string')
  assert.ok(response.result.instructions.includes('tool_api_unreachable'))

  const list = await h.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.deepEqual(list.result.tools.map(tool => tool.name), TOOL_NAMES)
  assert.equal(list.result.nextCursor, undefined)
  for (const tool of list.result.tools) {
    assert.equal(tool.inputSchema.type, 'object')
    assert.equal(tool.inputSchema.additionalProperties, false)
  }
  assert.equal(await h.mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
  assert.equal(h.mcp.initialized, true)
})

test('list_workers reads the loopback fake with an explicit Host and no Origin', async t => {
  const workers = [{ id: 'wood-1', role: 'lenhador', connected: true, tools: ['gather'] }]
  const fake = await fakeServer((call, res) => {
    if (call.method === 'GET' && call.url === '/v1/workers') return json(res, 200, workers)
    json(res, 404, { error: 'not_found' })
  })
  t.after(() => fake.close())
  const h = harness({ url: `http://127.0.0.1:${fake.port}` })
  t.after(() => h.close())
  await initialize(h)

  const response = await h.send(callTool('list_workers', {}))
  assert.equal(response.result.isError, undefined)
  assert.equal(textOf(response), JSON.stringify(workers))
  assert.equal(fake.calls.length, 1)
  assert.equal(fake.calls[0].method, 'GET')
  assert.equal(fake.calls[0].url, '/v1/workers')
  assert.equal(fake.calls[0].headers.host, `127.0.0.1:${fake.port}`)
  assert.equal(fake.calls[0].headers.origin, undefined)
})

test('gather sends one JSON POST with only task_id, objective and args', async t => {
  const result = { success: true, result: { ok: true } }
  const fake = await fakeServer((call, res) => {
    if (call.method === 'POST' && call.url === '/v1/workers/wood-1/tools/gather') return json(res, 200, result)
    json(res, 404, { error: 'not_found' })
  })
  t.after(() => fake.close())
  const h = harness({ url: `http://127.0.0.1:${fake.port}` })
  t.after(() => h.close())
  await initialize(h)

  const response = await h.send(callTool('gather', {
    worker: 'wood-1', task_id: 'real-1', objective: 'collect wood',
    resource: 'oak_log', quantity: 6
  }))
  assert.equal(response.result.isError, undefined)
  assert.equal(textOf(response), JSON.stringify(result))
  assert.equal(fake.calls.length, 1)
  assert.equal(fake.calls[0].method, 'POST')
  assert.equal(fake.calls[0].url, '/v1/workers/wood-1/tools/gather')
  assert.equal(fake.calls[0].headers['content-type'], 'application/json')
  assert.equal(fake.calls[0].headers.origin, undefined)
  assert.deepEqual(JSON.parse(fake.calls[0].body), {
    task_id: 'real-1', objective: 'collect wood', args: { resource: 'oak_log', quantity: 6 }
  })
  assert.deepEqual(h.calls, [{ name: 'gather', worker: 'wood-1' }])
})

test('invalid local arguments never reach the Tool API', async t => {
  const fake = await fakeServer((call, res) => json(res, 200, { success: true }))
  t.after(() => fake.close())
  const h = harness({ url: `http://127.0.0.1:${fake.port}` })
  t.after(() => h.close())
  await initialize(h)

  const cases = [
    ['gather', { worker: 'wood-1', resource: 'oak_log', quantity: 6 }, 'missing_task_id'],
    ['gather', { worker: 'wood-1', task_id: 't1', resource: 'oak_log', quantity: 65 }, 'invalid_quantity'],
    ['gather', { worker: 'wood-1', task_id: 't1', resource: 'Oak Log', quantity: 6 }, 'invalid_resource'],
    ['move_to', { worker: 'wood-1', task_id: 't1', position: { x: 30000001, y: 0, z: 0 } }, 'invalid_position'],
    ['gather', { worker: 'wood-1', task_id: 't1', resource: 'oak_log', quantity: 6, extra: 1 }, 'unexpected_property'],
    ['eat', { worker: 'wood-1', task_id: 't1', objective: '' }, 'invalid_objective']
  ]
  for (const [name, args, code] of cases) {
    const response = await h.send(callTool(name, args))
    assert.equal(response.result.isError, true)
    assert.equal(textOf(response), `invalid_arguments: ${code}`)
  }
  assert.equal(fake.calls.length, 0)
  assert.equal(h.calls.length, 0)
})

test('rejected and unsuccessful API bodies surface as tool errors', async t => {
  const fake = await fakeServer((call, res) => {
    if (call.url.endsWith('/tools/eat')) return json(res, 400, { rejected: true, reason: 'worker_busy' })
    json(res, 200, { success: false, reason: 'cancelled' })
  })
  t.after(() => fake.close())
  const h = harness({ url: `http://127.0.0.1:${fake.port}` })
  t.after(() => h.close())
  await initialize(h)

  const rejected = await h.send(callTool('eat', { worker: 'wood-1', task_id: 't1' }))
  assert.equal(rejected.result.isError, true)
  assert.match(textOf(rejected), /worker_busy/)
  assert.equal(JSON.parse(textOf(rejected)).body.rejected, true)

  const failed = await h.send(callTool('deposit', { worker: 'wood-1', task_id: 't1' }))
  assert.equal(failed.result.isError, true)
  assert.equal(JSON.parse(textOf(failed)).reason, 'cancelled')
})

test('closed Tool API port returns tool_api_unreachable', async t => {
  const closed = await fakeServer()
  const port = closed.port
  await closed.close()
  const h = harness({ url: `http://127.0.0.1:${port}` })
  t.after(() => h.close())
  await initialize(h)

  const response = await h.send(callTool('list_workers', {}))
  assert.equal(response.result.isError, true)
  const body = JSON.parse(textOf(response))
  assert.equal(body.error, 'tool_api_unreachable')
  assert.equal(body.code, 'ECONNREFUSED')
})

test('parseToolApiUrl restricts scheme, host, path and explicit port', () => {
  assert.deepEqual(parseToolApiUrl('http://127.0.0.1:3091'), {
    href: 'http://127.0.0.1:3091', hostname: '127.0.0.1', port: 3091
  })
  assert.throws(() => parseToolApiUrl('http://192.168.0.74:3091'), /tool_api_url_not_loopback/)
  assert.throws(() => parseToolApiUrl('http://0.0.0.0:3091'), /tool_api_url_not_loopback/)
  assert.throws(() => parseToolApiUrl('http://[::1]:3091'), /tool_api_url_not_loopback/)
  assert.throws(() => parseToolApiUrl('http://127.0.0.1:3091/v1'), /tool_api_url_invalid/)
  assert.throws(() => parseToolApiUrl('https://127.0.0.1:3091'), /tool_api_url_invalid/)
  assert.throws(() => parseToolApiUrl('http://127.0.0.1'), /tool_api_url_invalid/)
  assert.deepEqual(readTimeouts({}), { readTimeoutMs: 5000, actionTimeoutMs: 600000 })
  assert.throws(() => readTimeouts({ MBOT_MCP_READ_TIMEOUT_MS: '99' }), /mcp_timeout_invalid/)
})

test('entrypoint exits 1 for an external URL with no stdout output', async () => {
  const { child, output } = await spawnEntrypoint({ MBOT_TOOL_API_URL: 'http://10.0.0.1:3091' })
  const [code] = await once(child, 'close')
  assert.equal(code, 1)
  assert.match(output().stderr, /tool_api_url_not_loopback/)
  assert.equal(output().stdout, '')
})

test('entrypoint writes only the initialize JSON-RPC line to stdout', async () => {
  const { child, output } = await spawnEntrypoint({ MBOT_TOOL_API_URL: 'http://127.0.0.1:3091' })
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: INIT_PARAMS }) + '\n')
  await waitForStdout(output)
  child.stdin.end()
  const [code] = await once(child, 'close')

  assert.equal(code, 0)
  const lines = output().stdout.trim().split('\n').filter(Boolean)
  assert.equal(lines.length, 1)
  const response = JSON.parse(lines[0])
  assert.equal(response.id, 0)
  assert.equal(response.result.protocolVersion, '2025-06-18')
  assert.match(output().stderr, /stdio ready tool_api=http:\/\/127\.0\.0\.1:3091/)
  assert.doesNotMatch(output().stdout, /stdio ready/)
})

test('unknown methods and calls before initialize get protocol errors', async t => {
  const h = harness()
  t.after(() => h.close())

  const early = await h.send(callTool('list_workers', {}, 1))
  assert.equal(early.error.code, -32600)
  assert.equal(early.error.message, 'not_initialized')

  await initialize(h, 2)
  const unknown = await h.send({ jsonrpc: '2.0', id: 3, method: 'resources/list' })
  assert.equal(unknown.error.code, -32601)
  assert.equal(unknown.error.message, 'method_not_found')

  const again = await initialize(h, 4)
  assert.equal(again.error.code, -32600)
  assert.equal(again.error.message, 'already_initialized')

  const unknownTool = await h.send(callTool('execute', {}, 5))
  assert.equal(unknownTool.error.code, -32602)
  assert.equal(unknownTool.error.message, 'unknown_tool')
})

test('an unanswered API call times out and returns tool_api_timeout', async t => {
  const fake = await fakeServer(() => {})
  t.after(() => { fake.server.closeAllConnections?.(); return fake.close() })
  const h = harness({ url: `http://127.0.0.1:${fake.port}`, actionTimeoutMs: 200 })
  t.after(() => h.close())
  await initialize(h)

  const started = Date.now()
  const response = await h.send(callTool('eat', { worker: 'wood-1', task_id: 't1' }))
  assert.ok(Date.now() - started < 2000)
  assert.equal(response.result.isError, true)
  assert.equal(JSON.parse(textOf(response)).error, 'tool_api_timeout')
})

test('an unknown protocol version is answered with 2025-06-18', async t => {
  const h = harness()
  t.after(() => h.close())
  const response = await initialize(h, 1, { ...INIT_PARAMS, protocolVersion: '2026-07-28' })
  assert.equal(response.result.protocolVersion, '2025-06-18')
})

test('notifications/cancelled aborts an in-flight tools/call without stopping the worker', async t => {
  const fake = await fakeServer(() => {})
  t.after(() => { fake.server.closeAllConnections?.(); return fake.close() })
  const h = harness({ url: `http://127.0.0.1:${fake.port}`, actionTimeoutMs: 5000 })
  t.after(() => h.close())
  await initialize(h)

  const pending = h.mcp.handleMessage(callTool('gather', {
    worker: 'wood-1', task_id: 't1', resource: 'oak_log', quantity: 1
  }, 7))
  for (let i = 0; i < 100 && fake.calls.length === 0; i++) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  assert.equal(fake.calls.length, 1)
  assert.equal(await h.mcp.handleMessage({
    jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 }
  }), null)

  const response = await pending
  assert.equal(response.result.isError, true)
  assert.equal(JSON.parse(textOf(response)).error, 'cancelled')
})

test('blank stdio lines are ignored and malformed JSON gets parse_error', async t => {
  const input = new PassThrough()
  const output = new PassThrough()
  let stdout = ''
  output.on('data', chunk => { stdout += chunk.toString() })
  const mcp = createMbotMcp({ toolApiUrl: 'http://127.0.0.1:3091' })
  const done = serveStdio({ input, output, mcp })
  t.after(async () => { input.end(); await done })

  input.write('\n  \n{bad json\n')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(stdout, '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"parse_error"}}\n')
})

test('invalid JSON and oversized responses become tool errors', async t => {
  const fake = await fakeServer((call, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    if (call.url === '/v1/workers') return res.end('{not json')
    res.end('x'.repeat(1024 * 1024 + 1))
  })
  t.after(() => fake.close())
  const h = harness({ url: `http://127.0.0.1:${fake.port}` })
  t.after(() => h.close())
  await initialize(h)

  const invalid = await h.send(callTool('list_workers', {}))
  assert.equal(invalid.result.isError, true)
  const invalidBody = JSON.parse(textOf(invalid))
  assert.equal(invalidBody.error, 'tool_api_invalid_json')
  assert.equal(invalidBody.status, 200)
  assert.equal(invalidBody.preview, '{not json')

  const huge = await h.send(callTool('eat', { worker: 'wood-1', task_id: 't1' }))
  assert.equal(huge.result.isError, true)
  assert.equal(JSON.parse(textOf(huge)).error, 'tool_api_response_too_large')
})
