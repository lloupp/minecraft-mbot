// Iniciador/supervisor do bot.
// - Mostra a saída no console e grava o mesmo conteúdo em logs/bot-run.log.
// - Com --supervise (ou MBOT_SUPERVISE=1), reinicia o index.js se ele cair
//   com código diferente de 0, com backoff exponencial (10s até 60s).
// - Circuit breaker: quedas rápidas e repetidas (servidor desligado) não viram
//   loop eterno. O supervisor entra em espera ativa do servidor, com estado
//   persistido, e só volta a subir o processo quando o TCP responde.
// - Ctrl+C encerra o bot e o supervisor.
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const { SupervisorPolicy } = require('./lib/supervisor-policy')
const { loadLocalEnv, connectionSettings } = require('./lib/connection-config')

const root = __dirname
loadLocalEnv(path.join(root, '.env'))
const connection = connectionSettings()
const logDir = path.join(root, 'logs')
fs.mkdirSync(logDir, { recursive: true })
const logFile = path.join(logDir, 'bot-run.log')
const out = fs.createWriteStream(logFile, { flags: 'a', encoding: 'utf8' })

const supervise = process.argv.includes('--supervise') || process.env.MBOT_SUPERVISE === '1'
const baseDelay = Math.max(1000, Number(process.env.MBOT_RESTART_MS) || 10000)
const maxDelay = Math.max(baseDelay, Number(process.env.MBOT_RESTART_MAX_MS) || 60000)

let child = null
let stopping = false
let finished = false
let restartTimer = null
let stableTimer = null
let childStartedAt = 0

function line (text) {
  const msg = String(text)
  out.write(msg + '\n')
  console.log(msg)
}

const policy = new SupervisorPolicy({
  baseDelayMs: baseDelay,
  maxDelayMs: maxDelay,
  fastFailSeconds: Math.max(1, Number(process.env.MBOT_FAST_FAIL_SECONDS) || 5),
  maxFastFailures: Math.max(2, Number(process.env.MBOT_MAX_FAST_FAILURES) || 4),
  waitIntervalMs: Math.max(1000, Number(process.env.MBOT_SERVER_WAIT_MS) || 30000),
  maxWaitMs: Math.max(0, Number(process.env.MBOT_SERVER_WAIT_MAX_MS) || 0),
  stateFile: process.env.MBOT_SUPERVISOR_STATE || path.join(root, '.data', 'supervisor-state.json'),
  host: connection.host,
  port: connection.port || 25565,
  log: (msg) => line(msg)
})

function tee (stream, dest) {
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    dest.write(chunk)
    out.write(chunk)
  })
}

function finish (code) {
  if (finished) return
  finished = true
  if (restartTimer) clearTimeout(restartTimer)
  if (stableTimer) clearTimeout(stableTimer)
  out.write(`[supervisor] encerrado (code=${code == null ? 0 : code})\n`)
  out.end(() => {
    console.log(`\n[iniciar-bot] Bot encerrado. Log: ${logFile}`)
    process.exit(code == null ? 0 : code)
  })
}

function start () {
  if (stopping || finished) return
  childStartedAt = Date.now()
  line(`\n===== ${new Date().toISOString()} iniciando index.js${supervise ? ' (supervisionado)' : ''} =====`)
  child = spawn(process.execPath, [path.join(root, 'index.js')], {
    cwd: root,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: process.env
  })
  tee(child.stdout, process.stdout)
  tee(child.stderr, process.stderr)

  child.on('error', (err) => line(`[supervisor] erro ao iniciar o bot: ${err.message}`))
  child.on('exit', (code, signal) => {
    const aliveSeconds = Math.round((Date.now() - childStartedAt) / 1000)
    child = null
    if (stableTimer) { clearTimeout(stableTimer); stableTimer = null }
    if (stopping) {
      finish(code)
      return
    }
    // 0 = encerramento pedido pelo próprio bot (!parar): não reinicia.
    if (!supervise || code === 0) {
      finish(code)
      return
    }

    const decision = policy.onExit({ code, signal, aliveSeconds })
    if (decision.action === 'stop') {
      finish(decision.code)
      return
    }
    if (decision.action === 'wait_server') {
      line(`[supervisor] servidor indisponível; aguardando ${connection.host}:${connection.port || 25565} voltar (estado em .data/supervisor-state.json)`)
      policy.waitForServer().then((result) => {
        if (finished || stopping) return
        if (result === 'up') {
          line('[supervisor] servidor respondeu; reiniciando o bot')
          start()
        } else {
          line(`[supervisor] desistindo de esperar o servidor (${result})`)
          finish(result === 'timeout' ? 75 : 1)
        }
      }).catch((err) => {
        line(`[supervisor] erro ao aguardar o servidor: ${err.message}`)
        finish(1)
      })
      return
    }

    line(`[supervisor] bot caiu (code=${code} signal=${signal || '-'}) após ${aliveSeconds}s; reiniciando em ${Math.round(decision.delayMs / 1000)}s (tentativa ${decision.attempt})`)
    restartTimer = setTimeout(start, decision.delayMs)
  })

  // Ficou de pé 60s: não é loop de inicialização. Zera o contador persistido.
  stableTimer = setTimeout(() => {
    stableTimer = null
    if (!stopping && !finished && child) policy.onStable()
  }, 60000)
  stableTimer.unref?.()
}

function stop (signal) {
  if (stopping) return
  stopping = true
  if (restartTimer) clearTimeout(restartTimer)
  if (stableTimer) clearTimeout(stableTimer)
  line(`[supervisor] encerrando (${signal})...`)
  if (child && child.exitCode === null) {
    child.kill(signal)
    setTimeout(() => {
      if (child && child.exitCode === null) child.kill('SIGKILL')
    }, 5000).unref()
  } else {
    finish(0)
  }
}

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))

start()