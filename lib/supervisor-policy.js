// Política do supervisor: quantas quedas consecutivas e em quanto tempo.
// O caso real de 28/10: 4 quedas em 1s contra um servidor desligado viravam um
// loop de reinício. Aqui o supervisor entra em espera ativa do servidor (probe
// TCP), com estado persistido, em vez de continuar martelando o processo.
//
// A política é pura/injetável: `probe` e `now` podem ser substituídos em teste,
// e nenhum arquivo é tocado sem `stateFile`.

const net = require('node:net')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_STATE = Object.freeze({
  restarts: 0,
  fastFailures: 0,
  waiting: false,
  waitingSince: null,
  lastExitAt: null,
  lastCode: null,
  lastAliveSeconds: null
})

function tcpProbe ({ host, port, timeoutMs = 2000 }) {
  return new Promise((resolve) => {
    let done = false
    const socket = net.connect({ host, port })
    const finish = (value) => {
      if (done) return
      done = true
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(timeoutMs, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

class SupervisorPolicy {
  constructor ({
    baseDelayMs = 10000,
    maxDelayMs = 60000,
    fastFailSeconds = 5,
    maxFastFailures = 4,
    waitIntervalMs = 30000,
    maxWaitMs = 0,
    stateFile = null,
    probe = tcpProbe,
    host = '127.0.0.1',
    port = 25565,
    now = () => Date.now(),
    log = () => {}
  } = {}) {
    this.baseDelayMs = baseDelayMs
    this.maxDelayMs = maxDelayMs
    this.fastFailSeconds = fastFailSeconds
    this.maxFastFailures = maxFastFailures
    this.waitIntervalMs = waitIntervalMs
    this.maxWaitMs = maxWaitMs
    this.probe = probe
    this.host = host
    this.port = port
    this.now = now
    this.log = log
    this.stateFile = stateFile ? path.resolve(stateFile) : null
    this.state = { ...DEFAULT_STATE }
    if (this.stateFile) this.load()
  }

  load () {
    if (!this.stateFile) return this.state
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'))
      this.state = { ...DEFAULT_STATE, ...parsed }
    } catch {
      this.state = { ...DEFAULT_STATE }
    }
    return this.state
  }

  persist () {
    if (!this.stateFile) return
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true })
      fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2) + '\n', 'utf8')
    } catch (err) {
      this.log(`[supervisor] não consegui salvar estado: ${err.message}`)
    }
  }

  reset () {
    this.state = { ...DEFAULT_STATE }
    this.persist()
    return this.state
  }

  // Chamado quando o filho sai. `aliveSeconds` é medido pelo supervisor.
  onExit ({ code = null, aliveSeconds = 0 } = {}) {
    const now = this.now()
    this.state.lastExitAt = now
    this.state.lastCode = code
    this.state.lastAliveSeconds = aliveSeconds

    if (code === 0) {
      this.reset()
      return { action: 'stop', code: 0 }
    }

    const fast = aliveSeconds <= this.fastFailSeconds
    this.state.fastFailures = fast ? this.state.fastFailures + 1 : 0

    // Um processo que ficou de pé tempo suficiente prova que o servidor está
    // acessível: fecha o circuit breaker e zera a contagem.
    if (!fast) {
      this.state.waiting = false
      this.state.waitingSince = null
    }

    if (this.state.waiting) {
      this.persist()
      return { action: 'wait_server' }
    }
    if (this.state.fastFailures >= this.maxFastFailures) {
      this.state.waiting = true
      this.state.waitingSince = now
      this.persist()
      this.log(`[supervisor] ${this.state.fastFailures} quedas rápidas seguidas; esperando o servidor voltar`)
      return { action: 'wait_server' }
    }

    this.state.restarts += 1
    const delayMs = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (this.state.restarts - 1))
    this.persist()
    return { action: 'restart', delayMs, attempt: this.state.restarts, fastFailures: this.state.fastFailures }
  }

  // Chamado quando o processo fica de pé tempo suficiente para não ser loop de
  // inicialização. Zera o contador e libera o supervisor.
  onStable () {
    this.state.restarts = 0
    this.state.fastFailures = 0
    this.state.waiting = false
    this.state.waitingSince = null
    this.persist()
    return this.state
  }

  isWaiting () {
    return this.state.waiting === true
  }

  async waitForServer ({ signal = null } = {}) {
    if (!this.isWaiting()) return 'up'
    const started = this.now()
    while (!signal?.aborted) {
      const up = await this.probe({ host: this.host, port: this.port })
      if (up) {
        this.onStable()
        this.log('[supervisor] servidor respondeu; retomando o bot')
        return 'up'
      }
      if (this.maxWaitMs > 0 && this.now() - started >= this.maxWaitMs) {
        this.log(`[supervisor] servidor indisponível por mais de ${Math.round(this.maxWaitMs / 60000)} min; encerrando`)
        return 'timeout'
      }
      await new Promise((resolve) => setTimeout(resolve, this.waitIntervalMs))
    }
    return 'aborted'
  }
}

module.exports = { SupervisorPolicy, tcpProbe, DEFAULT_STATE }