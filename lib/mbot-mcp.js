'use strict'

const http = require('node:http')
const readline = require('node:readline')

const MAX_RESPONSE_BYTES = 1024 * 1024
const MAX_LINE_LENGTH = 1048576
const MAX_COUNT = 64
const MAX_COORD = 30000000
const ID_PATTERN = /^[a-zA-Z0-9._:-]{1,120}$/
const NAME_PATTERN = /^[a-z0-9_:-]{1,80}$/i
const PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18'])
const DEFAULT_PROTOCOL_VERSION = '2025-06-18'

const INSTRUCTIONS = 'Servidor MCP local do minecraft-mbot. Fala só com a Tool API em loopback, que precisa de MBOT_TOOL_API=1 no processo do bot. Não abre mundo, não injeta chat e não chama Julia ou Laya. Chamadas que mudam o mundo bloqueiam até o worker terminar ou rejeitar; repetir exige o mesmo task_id e os mesmos args. Para cancelar o worker, chame stop_worker. Abortar a chamada MCP não para o worker. Se a API estiver desligada, as ferramentas retornam tool_api_unreachable.'

function fail(message) {
  const error = new Error(message)
  return error
}

function parseToolApiUrl(value) {
  if (typeof value !== 'string' || !value) throw fail('tool_api_url_invalid')
  let url
  try {
    url = new URL(value)
  } catch {
    throw fail('tool_api_url_invalid')
  }
  // A allowlist de host vem antes dos demais checks para manter o erro de
  // destino externo distinto de uma URL loopback mal formada.
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
    throw fail('tool_api_url_not_loopback')
  }
  if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) {
    throw fail('tool_api_url_invalid')
  }
  if (url.pathname !== '' && url.pathname !== '/') throw fail('tool_api_url_invalid')
  if (!/^[0-9]+$/.test(url.port)) throw fail('tool_api_url_invalid')
  const port = Number(url.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw fail('tool_api_url_invalid')
  return { href: `http://${url.hostname}:${port}`, hostname: url.hostname, port }
}

function readTimeout(env, name, fallback, max) {
  const raw = env?.[name]
  if (raw === undefined || raw === '' || raw === null) return fallback
  if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) throw fail('mcp_timeout_invalid')
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 100 || value > max) throw fail('mcp_timeout_invalid')
  return value
}

function readTimeouts(env) {
  return {
    readTimeoutMs: readTimeout(env, 'MBOT_MCP_READ_TIMEOUT_MS', 5000, 30000),
    actionTimeoutMs: readTimeout(env, 'MBOT_MCP_ACTION_TIMEOUT_MS', 600000, 600000)
  }
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) freeze(value[key])
    Object.freeze(value)
  }
  return value
}

const WORKER_SCHEMA = freeze({ type: 'string', pattern: '^[a-zA-Z0-9._:-]{1,120}$' })
const TASK_ID_SCHEMA = freeze({ type: 'string', pattern: '^[a-zA-Z0-9._:-]{1,120}$' })
const OBJECTIVE_SCHEMA = freeze({ type: 'string', minLength: 1, maxLength: 500 })
const RESOURCE_SCHEMA = freeze({ type: 'string', pattern: '^[a-zA-Z0-9_:-]{1,80}$' })
const QUANTITY_SCHEMA = freeze({ type: 'integer', minimum: 1, maximum: MAX_COUNT })
const COORD_SCHEMA = freeze({ type: 'number', minimum: -MAX_COORD, maximum: MAX_COORD })
const POSITION_SCHEMA = freeze({
  type: 'object',
  additionalProperties: false,
  required: ['x', 'y', 'z'],
  properties: { x: COORD_SCHEMA, y: COORD_SCHEMA, z: COORD_SCHEMA }
})

function schema(fields, required) {
  return freeze({ type: 'object', additionalProperties: false, required: freeze([...required]), properties: freeze(fields) })
}

const TOOL_DEFINITIONS = freeze([
  {
    name: 'list_workers',
    description: 'Lista os workers ligados à Tool API local. Não inclui o bot principal e não cria bots.',
    inputSchema: schema({}, [])
  },
  {
    name: 'get_worker_state',
    description: 'Estado somente leitura de um worker: vida, fome, posição, inventário, tarefa atual, ações disponíveis e se está ocupado.',
    inputSchema: schema({ worker: WORKER_SCHEMA }, ['worker'])
  },
  {
    name: 'list_worker_tools',
    description: 'Ações que esse worker aceita agora. Ação ausente será rejeitada pela Tool API.',
    inputSchema: schema({ worker: WORKER_SCHEMA }, ['worker'])
  },
  {
    name: 'stop_worker',
    description: 'Cancela a ação API desse worker. Não desconecta o bot, não executa !parar e não substitui uma chamada MCP abortada.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA }, ['worker'])
  },
  {
    name: 'eat',
    description: 'Faz o worker ocioso comer. Bloqueia até a Tool API terminar ou rejeitar. Exige task_id estável; repetir o mesmo task_id com os mesmos args é replay idempotente.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA }, ['worker', 'task_id'])
  },
  {
    name: 'move_to',
    description: 'Move o worker até position x,y,z. Bloqueia até a Tool API verificar a posição. Exige task_id. Coordenada absoluta acima de 30000000 é rejeitada aqui.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA, position: POSITION_SCHEMA }, ['worker', 'task_id', 'position'])
  },
  {
    name: 'gather',
    description: 'Coleta resource (nome Minecraft, ex. oak_log), quantity 1 a 64. Sucesso só se a Tool API marcar verified e gathered >= quantity. Exige task_id. Não cria missão.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA, resource: RESOURCE_SCHEMA, quantity: QUANTITY_SCHEMA }, ['worker', 'task_id', 'resource', 'quantity'])
  },
  {
    name: 'craft',
    description: 'Fabrica item, quantity 1 a 64, pelo executor determinístico do worker. Exige task_id.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA, item: RESOURCE_SCHEMA, quantity: QUANTITY_SCHEMA }, ['worker', 'task_id', 'item', 'quantity'])
  },
  {
    name: 'deposit',
    description: 'Deposita no estoque já configurado do worker. Exige task_id. Não configura baú.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA }, ['worker', 'task_id'])
  },
  {
    name: 'withdraw',
    description: 'Retira item do estoque do worker, quantity 1 a 64. Exige task_id.',
    inputSchema: schema({ worker: WORKER_SCHEMA, task_id: TASK_ID_SCHEMA, objective: OBJECTIVE_SCHEMA, item: RESOURCE_SCHEMA, quantity: QUANTITY_SCHEMA }, ['worker', 'task_id', 'item', 'quantity'])
  }
])

const TOOL_SPECS = freeze({
  list_workers: { action: null, method: 'GET', path: '/v1/workers', worker: false, taskId: false, objective: false },
  get_worker_state: { action: null, method: 'GET', path: '/state', worker: true, taskId: false, objective: false },
  list_worker_tools: { action: null, method: 'GET', path: '/tools', worker: true, taskId: false, objective: false },
  stop_worker: { action: 'stop', method: 'POST', worker: true, taskId: 'optional', objective: true },
  eat: { action: 'eat', method: 'POST', worker: true, taskId: 'required', objective: true },
  move_to: { action: 'move_to', method: 'POST', worker: true, taskId: 'required', objective: true },
  gather: { action: 'gather', method: 'POST', worker: true, taskId: 'required', objective: true },
  craft: { action: 'craft', method: 'POST', worker: true, taskId: 'required', objective: true },
  deposit: { action: 'deposit', method: 'POST', worker: true, taskId: 'required', objective: true },
  withdraw: { action: 'withdraw', method: 'POST', worker: true, taskId: 'required', objective: true }
})

const TOOL_INDEX = new Map(TOOL_DEFINITIONS.map(definition => [definition.name, definition]))

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function validateCall(name, args) {
  const definition = TOOL_INDEX.get(name)
  const spec = TOOL_SPECS[name]
  for (const key of Object.keys(args)) {
    if (!has(definition.inputSchema.properties, key)) return { error: 'unexpected_property' }
  }

  const value = { worker: null, task_id: null, objective: null, args: {} }
  if (spec.worker) {
    if (!has(args, 'worker')) return { error: 'missing_worker' }
    if (typeof args.worker !== 'string' || !ID_PATTERN.test(args.worker)) return { error: 'invalid_worker' }
    value.worker = args.worker
  }
  if (spec.taskId === 'required' || (spec.taskId === 'optional' && has(args, 'task_id'))) {
    if (!has(args, 'task_id') && spec.taskId === 'required') return { error: 'missing_task_id' }
    if (typeof args.task_id !== 'string' || !ID_PATTERN.test(args.task_id)) return { error: 'invalid_task_id' }
    value.task_id = args.task_id
  }
  if (spec.objective && has(args, 'objective')) {
    const objective = args.objective
    if (typeof objective !== 'string' || objective.length < 1 || objective.length > 500) return { error: 'invalid_objective' }
    value.objective = objective
  }

  if (name === 'gather' || name === 'craft' || name === 'withdraw') {
    const nameKey = name === 'gather' ? 'resource' : 'item'
    if (!has(args, nameKey)) return { error: `missing_${nameKey}` }
    if (typeof args[nameKey] !== 'string' || !NAME_PATTERN.test(args[nameKey])) return { error: `invalid_${nameKey}` }
    if (!has(args, 'quantity')) return { error: 'missing_quantity' }
    const quantity = args.quantity
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_COUNT) {
      return { error: 'invalid_quantity' }
    }
    value.args = { [nameKey]: args[nameKey], quantity }
  } else if (name === 'move_to') {
    if (!has(args, 'position')) return { error: 'missing_position' }
    const position = args.position
    let valid = Boolean(position) && typeof position === 'object' && !Array.isArray(position)
    if (valid) valid = Object.keys(position).length === 3 && ['x', 'y', 'z'].every(key => has(position, key))
    if (valid) {
      valid = ['x', 'y', 'z'].every(key => typeof position[key] === 'number'
        && Number.isFinite(position[key]) && Math.abs(position[key]) <= MAX_COORD)
    }
    if (!valid) return { error: 'invalid_position' }
    value.args = { position: { x: position.x, y: position.y, z: position.z } }
  }
  return { value }
}

function toolPath(spec, worker, action) {
  if (spec.action === null && spec.path === '/v1/workers') return spec.path
  const base = `/v1/workers/${encodeURIComponent(worker)}`
  if (spec.action === null) return `${base}${spec.path}`
  return `${base}/tools/${encodeURIComponent(action)}`
}

function unreachable(error) {
  return { error: 'tool_api_unreachable', code: error?.code || String(error?.message || error) }
}

function requestToolApi({ target, method, path, payload, timeoutMs, signal }) {
  let req
  let finish
  const promise = new Promise(resolve => {
    let settled = false
    let timedOut = false
    const raw = payload == null ? null : Buffer.from(JSON.stringify(payload))
    const headers = { Host: `${target.hostname}:${target.port}` }
    if (raw) {
      headers['content-type'] = 'application/json'
      headers['content-length'] = String(raw.length)
    }
    finish = result => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      timedOut = true
      req.destroy()
      finish({ ok: false, error: { error: 'tool_api_timeout' } })
    }, timeoutMs)
    timer.unref?.()

    req = http.request({
      protocol: 'http:', hostname: target.hostname, port: target.port,
      method, path, headers, ...(signal ? { signal } : {})
    }, res => {
      const chunks = []
      let size = 0
      let tooLarge = false
      res.on('data', chunk => {
        if (tooLarge) return
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          tooLarge = true
          res.destroy()
          finish({ ok: false, error: { error: 'tool_api_response_too_large' } })
          return
        }
        chunks.push(chunk)
      })
      res.on('error', error => {
        if (signal?.aborted) finish({ ok: false, error: { error: 'cancelled' } })
        else if (!timedOut) finish({ ok: false, error: unreachable(error) })
      })
      res.on('end', () => {
        if (tooLarge || settled) return
        const status = res.statusCode
        const text = Buffer.concat(chunks).toString('utf8')
        let body
        try {
          body = JSON.parse(text)
        } catch {
          finish({ ok: false, error: { error: 'tool_api_invalid_json', status, preview: text.slice(0, 200) } })
          return
        }
        finish({ ok: true, status, body })
      })
    })
    req.on('error', error => {
      if (signal?.aborted) finish({ ok: false, error: { error: 'cancelled' } })
      else if (!timedOut) finish({ ok: false, error: unreachable(error) })
    })
    if (raw) req.write(raw)
    req.end()
  })
  return { promise, req, finish }
}

function errorToolResult(error) {
  return { content: [{ type: 'text', text: JSON.stringify(error) }], isError: true }
}

function localToolResult(code) {
  return { content: [{ type: 'text', text: `invalid_arguments: ${code}` }], isError: true }
}

function toolResult(response) {
  if (!response.ok) return errorToolResult(response.error)
  const { status, body } = response
  const text = JSON.stringify(body)
  if (status >= 200 && status < 300) {
    const rejected = body && typeof body === 'object' && body.rejected === true
    const failed = body && typeof body === 'object' && body.success === false
    return rejected || failed
      ? { content: [{ type: 'text', text }], isError: true }
      : { content: [{ type: 'text', text }] }
  }
  return errorToolResult({ error: 'tool_api_http', status, body })
}

function idKey(id) {
  if (id === null) return 'null:null'
  return `${typeof id}:${String(id)}`
}

function createMbotMcp({ toolApiUrl = 'http://127.0.0.1:3091', readTimeoutMs, actionTimeoutMs, onCall } = {}) {
  const target = typeof toolApiUrl === 'string' ? parseToolApiUrl(toolApiUrl) : toolApiUrl
  const readMs = readTimeoutMs == null ? 5000 : readTimeoutMs
  const actionMs = actionTimeoutMs == null ? 600000 : actionTimeoutMs
  let initialized = false
  const pending = new Map()

  function success(id, result) {
    return { jsonrpc: '2.0', id, result }
  }

  function failure(id, code, message) {
    return { jsonrpc: '2.0', id, error: { code, message } }
  }

  function initialize(params, id) {
    if (!params || typeof params !== 'object' || Array.isArray(params)
      || typeof params.protocolVersion !== 'string'
      || !params.capabilities || typeof params.capabilities !== 'object' || Array.isArray(params.capabilities)
      || !params.clientInfo || typeof params.clientInfo !== 'object' || Array.isArray(params.clientInfo)
      || typeof params.clientInfo.name !== 'string' || typeof params.clientInfo.version !== 'string') {
      return failure(id, -32602, 'invalid_params')
    }
    initialized = true
    const protocolVersion = PROTOCOL_VERSIONS.has(params.protocolVersion) ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION
    return success(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'minecraft-mbot', version: '1.0.0' },
      instructions: INSTRUCTIONS
    })
  }

  function cancel(params) {
    if (!params || typeof params !== 'object' || params.requestId === undefined) return
    const entry = pending.get(idKey(params.requestId))
    if (entry) entry.abort()
  }

  async function callTool(id, params) {
    if (!params || typeof params !== 'object' || Array.isArray(params) || typeof params.name !== 'string') {
      return failure(id, -32602, 'invalid_params')
    }
    const definition = TOOL_INDEX.get(params.name)
    if (!definition) return failure(id, -32602, 'unknown_tool')
    const args = params.arguments === undefined ? {} : params.arguments
    if (!args || typeof args !== 'object' || Array.isArray(args)) return failure(id, -32602, 'invalid_params')

    const validated = validateCall(params.name, args)
    if (validated.error) return success(id, localToolResult(validated.error))

    const spec = TOOL_SPECS[params.name]
    if (typeof onCall === 'function') onCall({ name: params.name, worker: validated.value.worker })

    const controller = new AbortController()
    const method = spec.method
    const payload = method === 'POST'
      ? {
        task_id: validated.value.task_id ?? null,
        objective: validated.value.objective ?? null,
        args: validated.value.args
      }
      : null
    const outgoing = requestToolApi({
      target, method,
      path: toolPath(spec, validated.value.worker, spec.action),
      payload,
      timeoutMs: method === 'GET' ? readMs : actionMs,
      signal: controller.signal
    })
    const key = idKey(id)
    const entry = {
      abort() {
        controller.abort()
        outgoing.req.destroy()
        outgoing.finish({ ok: false, error: { error: 'cancelled' } })
      }
    }
    pending.set(key, entry)
    const response = await outgoing.promise
    if (pending.get(key) === entry) pending.delete(key)
    return success(id, toolResult(response))
  }

  async function handleMessage(message) {
    const hasId = Boolean(message) && typeof message === 'object' && !Array.isArray(message)
      && has(message, 'id')
    const id = hasId ? message.id : null
    try {
      if (!message || typeof message !== 'object' || Array.isArray(message)
        || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
        return hasId ? failure(id, -32600, 'invalid_request') : null
      }
      const method = message.method
      if (!hasId) {
        if (method === 'notifications/cancelled') cancel(message.params)
        return null
      }
      if (!initialized) {
        if (method === 'initialize') return initialize(message.params, id)
        if (method === 'ping') return success(id, {})
        return failure(id, -32600, 'not_initialized')
      }
      switch (method) {
        case 'initialize': return failure(id, -32600, 'already_initialized')
        case 'ping': return success(id, {})
        case 'logging/setLevel': return success(id, {})
        case 'tools/list': return success(id, { tools: TOOL_DEFINITIONS })
        case 'tools/call': return await callTool(id, message.params)
        default: return failure(id, -32601, 'method_not_found')
      }
    } catch (error) {
      return failure(id, -32603, String(error?.message ?? error))
    }
  }

  return { handleMessage, get initialized() { return initialized } }
}

function writeLine(output, message) {
  output.write(JSON.stringify(message) + '\n')
}

async function serveStdio({ input, output, mcp }) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity })
  rl.on('line', line => {
    if (line.length > MAX_LINE_LENGTH) {
      writeLine(output, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'message_too_large' } })
      return
    }
    if (line.trim() === '') return
    let message
    try {
      message = JSON.parse(line)
    } catch {
      writeLine(output, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse_error' } })
      return
    }
    void Promise.resolve()
      .then(() => mcp.handleMessage(message))
      .then(response => {
        if (response != null) writeLine(output, response)
      })
      .catch(error => {
        writeLine(output, { jsonrpc: '2.0', id: null, error: { code: -32603, message: String(error?.message ?? error) } })
      })
  })
  await new Promise(resolve => rl.once('close', resolve))
}

module.exports = { parseToolApiUrl, readTimeouts, TOOL_DEFINITIONS, createMbotMcp, serveStdio }
