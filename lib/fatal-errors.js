// Classificação e tratamento de falhas fatais do processo.
// O objetivo é não deixar uma exceção virar modo de falha silencioso: todo
// `uncaughtException`/`unhandledRejection` vira um registro estruturado e uma
// decisão explícita (continuar, isolar o worker ou encerrar com código que o
// supervisor entenda). A classificação é pura para poder ser testada sem
// carregar o index.js (que conecta no Minecraft).

const CONNECTION_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ESHUTDOWN',
  'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN'
])

const CONNECTION_MESSAGE = /socketClosed|server_shutdown|Conex[aã]o encerrada|connect ECONNREFUSED|read ECONNRESET|ECONNREFUSED/i
const WORKER_MESSAGE = /\bworker\b|col[oô]nia|\bbot\b/i
const FATAL_MESSAGE = /heap out of memory|allocation failed|JavaScript heap|out of memory/i

// `context.source` é 'uncaughtException' ou 'unhandledRejection'.
// `context.worker` é o nome do worker quando a origem é conhecida.
function classifyFatalError (error, context = {}) {
  const err = error || {}
  const message = String(err.message || err)
  const code = err.code || null
  const name = err.name || 'Error'

  if (CONNECTION_CODES.has(code) || CONNECTION_MESSAGE.test(message)) {
    return { kind: 'connection', action: 'exit', exitCode: 1, reason: code || 'connection_lost' }
  }
  if (context.worker || (WORKER_MESSAGE.test(context.source || '') && WORKER_MESSAGE.test(message))) {
    return { kind: 'worker', action: 'isolate', exitCode: null, reason: 'worker_isolated', worker: context.worker || null }
  }
  if (code === 'ERR_WORKER_OUT_OF_MEMORY' || name === 'RangeError' || FATAL_MESSAGE.test(message)) {
    return { kind: 'fatal', action: 'exit', exitCode: 70, reason: code || name || 'fatal' }
  }
  if (name === 'AssertionError') {
    return { kind: 'programming', action: 'exit', exitCode: 70, reason: 'assertion' }
  }
  // Rejeição desconhecida não derruba o processo: pode ser uma corrida já
  // tratada por quem chamou. Exceção não capturada desconhecida encerra para
  // não continuar com estado possivelmente corrompido.
  if (context.source === 'unhandledRejection') {
    return { kind: 'unknown', action: 'continue', exitCode: null, reason: code || name || 'unknown_rejection' }
  }
  return { kind: 'unknown', action: 'exit', exitCode: 70, reason: code || name || 'unknown_exception' }
}

function fatalRecord (error, context = {}) {
  const decision = classifyFatalError(error, context)
  return {
    type: 'fatal_error',
    source: context.source || 'unknown',
    kind: decision.kind,
    action: decision.action,
    exitCode: decision.exitCode,
    reason: decision.reason,
    worker: decision.worker || context.worker || null,
    code: error?.code || null,
    message: String(error?.message || error || '').slice(0, 500),
    stack: error?.stack ? String(error.stack).slice(0, 2000) : null,
    time: new Date().toISOString()
  }
}

// Instala os handlers no `target` (process por padrão). `onClassified` recebe o
// registro e pode isolar o worker; `exit` é injetável para teste.
function installFatalHandlers ({
  target = process,
  log = (record) => console.error(JSON.stringify(record)),
  onClassified = () => {},
  exit = (code) => target.exit(code)
} = {}) {
  let handling = false
  const handle = (source) => (error) => {
    const record = fatalRecord(error, { source })
    if (handling) {
      try { log({ ...record, duplicate: true }) } catch {}
      return
    }
    handling = true
    try { log(record) } catch {}
    try { onClassified(record, error) } catch (err) {
      try { log({ type: 'fatal_handler_error', message: String(err?.message || err) }) } catch {}
    }
    if (record.action === 'exit') {
      // Dá um tick para o log/persistência serem escritos antes de sair.
      setTimeout(() => exit(record.exitCode || 1), 10)
    } else {
      handling = false
    }
  }

  target.on('uncaughtException', handle('uncaughtException'))
  target.on('unhandledRejection', handle('unhandledRejection'))
  return { classify: classifyFatalError, record: fatalRecord }
}

module.exports = { classifyFatalError, fatalRecord, installFatalHandlers }