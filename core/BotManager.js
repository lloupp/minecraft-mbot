const ROLE_ALIASES = {
  minerador: 'minerador',
  mineradores: 'minerador',
  miner: 'minerador',
  miners: 'minerador',
  lenhador: 'lenhador',
  lenhadores: 'lenhador',
  lumberjack: 'lenhador',
  lumberjacks: 'lenhador',
  fazendeiro: 'fazendeiro',
  fazendeiros: 'fazendeiro',
  farmer: 'fazendeiro',
  farmers: 'fazendeiro',
  construtor: 'construtor',
  construtores: 'construtor',
  builder: 'construtor',
  builders: 'construtor',
  explorador: 'explorador',
  exploradores: 'explorador',
  explorer: 'explorador',
  explorers: 'explorador',
  guarda: 'guarda',
  guardas: 'guarda',
  guard: 'guarda',
  guards: 'guarda',
  ajudante: 'ajudante',
  ajudantes: 'ajudante',
  helper: 'ajudante',
  helpers: 'ajudante',
  artesao: 'artesao',
  artesaos: 'artesao',
  artisan: 'artesao',
  artisans: 'artesao'
}

class BotManager {
  constructor ({
    createBot,
    orchestratorName = 'eduardo_bot',
    maxBots = 12,
    autoRestore = false,
    restoreIntervalMs = 5000,
    restoreBaseDelayMs = 5000,
    restoreMaxDelayMs = 120000,
    maxRestoreAttempts = 5,
    onEvent = null,
    now = () => Date.now()
  }) {
    if (typeof createBot !== 'function') throw new Error('createBot é obrigatório')
    this.createBot = createBot
    this.orchestratorName = orchestratorName
    this.maxBots = maxBots
    this.autoRestore = Boolean(autoRestore)
    this.restoreIntervalMs = Math.max(50, Number(restoreIntervalMs) || 5000)
    this.restoreBaseDelayMs = Math.max(50, Number(restoreBaseDelayMs) || 5000)
    this.restoreMaxDelayMs = Math.max(this.restoreBaseDelayMs, Number(restoreMaxDelayMs) || 120000)
    this.maxRestoreAttempts = Math.max(1, Number(maxRestoreAttempts) || 5)
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {}
    this.now = now
    this.workers = new Map()
    // Escala pretendida (nome -> papel): só muda com create/remove/stopAll. Um worker
    // que cai (servidor reiniciou, timeout) sai de `workers`, mas continua aqui para
    // ser restaurado quando o processo voltar.
    this.roster = new Map()
    this.sequence = new Map()
    this.stopped = false
    this.restoreTimers = new Map()
    this.restoreTimer = null
    this.metricsState = {
      workerLost: 0,
      restoreFailures: 0,
      reconnects: 0,
      recovered: 0,
      permanentFailures: 0,
      lastError: null
    }
  }

  normalizeRole(role) {
    return ROLE_ALIASES[String(role || 'ajudante').toLowerCase()] || null
  }

  // Só quem está de pé ocupa vaga: um worker desconectado não pode bloquear a
  // criação de outro enquanto o roster tenta trazê-lo de volta.
  activeWorkers() {
    return [...this.workers.values()].filter((worker) =>
      worker.status === 'ativo' || worker.status === 'conectando' || worker.status === 'erro')
  }

  capacity() {
    return Math.max(0, this.maxBots - 1 - this.activeWorkers().length)
  }

  nextName(role) {
    const next = (this.sequence.get(role) || 0) + 1
    this.sequence.set(role, next)
    return `${role}_${String(next).padStart(2, '0')}`
  }

  _emit (type, payload) {
    try { this.onEvent(type, payload) } catch { /* telemetria não derruba o bot */ }
  }

  _attach (worker) {
    const bot = worker.bot
    bot.once?.('spawn', () => {
      if (this.workers.get(worker.name) !== worker || worker.bot !== bot) return
      worker.status = 'ativo'
      worker.restoreAttempts = 0
      worker.permanent = false
      worker.failures = 0
      worker.lastError = null
      this.metricsState.recovered += worker.reconnecting ? 1 : 0
      worker.reconnecting = false
      this._emit('workerOnline', { name: worker.name, role: worker.role })
    })
    bot.once?.('end', (reason) => {
      // Um `end` atrasado do bot antigo não pode desligar o substituto.
      if (this.workers.get(worker.name) !== worker || worker.bot !== bot) return
      this._onWorkerEnd(worker, reason)
    })
    bot.on?.('error', (err) => {
      if (this.workers.get(worker.name) !== worker || worker.bot !== bot) return
      worker.status = 'erro'
      worker.lastError = err?.message || String(err)
    })
  }

  _onWorkerEnd (worker, reason) {
    const message = typeof reason === 'string' ? reason : (reason?.message || null)
    worker.status = 'desconectado'
    worker.disconnectedAt = this.now()
    worker.lastError = message
    worker.failures = (worker.failures || 0) + 1
    this.metricsState.workerLost += 1
    this.metricsState.lastError = message
    this._emit('workerLost', { name: worker.name, role: worker.role, reason: message, failures: worker.failures })
    if (this.autoRestore && !this.stopped) this._scheduleRestore(worker.name)
  }

  _scheduleRestore (name, delayMs = null) {
    if (!this.autoRestore || this.stopped) return
    if (this.restoreTimers.has(name)) return
    const role = this.roster.get(name)
    const worker = this.workers.get(name)
    if (!role || !worker || worker.permanent) return
    const attempts = worker.restoreAttempts || 0
    if (attempts >= this.maxRestoreAttempts) {
      worker.permanent = true
      worker.status = 'falha_permanente'
      this.metricsState.permanentFailures += 1
      this._emit('workerPermanent', { name, role, failures: worker.failures })
      return
    }
    const wait = delayMs == null
      ? Math.min(this.restoreMaxDelayMs, this.restoreBaseDelayMs * 2 ** attempts)
      : delayMs
    const timer = setTimeout(() => {
      this.restoreTimers.delete(name)
      this._restore(name).catch((err) => {
        this.metricsState.restoreFailures += 1
        this.metricsState.lastError = err?.message || String(err)
        this._emit('workerRestoreFailed', { name, role, error: err?.message || String(err) })
        this._scheduleRestore(name)
      })
    }, wait)
    timer.unref?.()
    this.restoreTimers.set(name, timer)
  }

  async _restore (name) {
    if (this.stopped) return false
    const role = this.roster.get(name)
    const worker = this.workers.get(name)
    if (!role || !worker || worker.permanent) return false
    if (worker.status === 'ativo' || worker.status === 'conectando' || worker.reconnecting) return false
    // Não estoura o limite da colônia se um worker novo foi criado enquanto
    // este estava offline.
    if (this.activeWorkers().length >= Math.max(0, this.maxBots - 1)) return false
    if ((worker.restoreAttempts || 0) >= this.maxRestoreAttempts) {
      worker.permanent = true
      worker.status = 'falha_permanente'
      this.metricsState.permanentFailures += 1
      this._emit('workerPermanent', { name, role, failures: worker.failures })
      return false
    }
    worker.restoreAttempts = (worker.restoreAttempts || 0) + 1
    worker.reconnecting = true
    worker.status = 'reconectando'
    this._emit('workerRestoring', { name, role, attempt: worker.restoreAttempts })
    let bot
    try {
      bot = await this.createBot({ name, role })
    } catch (err) {
      worker.reconnecting = false
      worker.status = 'desconectado'
      worker.lastError = err?.message || String(err)
      throw err
    }
    // O processo pode ter sido encerrado (ou o worker removido) durante o
    // `createBot`: não deixa um bot órfão conectado.
    if (this.stopped || this.roster.get(name) !== role || this.workers.get(name) !== worker) {
      try { bot.quit?.() } catch {}
      worker.reconnecting = false
      return false
    }
    worker.bot = bot
    worker.reconnecting = false
    worker.status = 'conectando'
    this.metricsState.reconnects += 1
    this._attach(worker)
    this._emit('workerRecreated', { name, role, attempt: worker.restoreAttempts })
    return true
  }

  // Varre o roster e reconduz quem caiu. Chamado em intervalo pelo startRestore.
  async restoreDue () {
    if (!this.autoRestore || this.stopped) return []
    const restored = []
    for (const name of this.roster.keys()) {
      const worker = this.workers.get(name)
      if (!worker || worker.permanent || worker.reconnecting) continue
      if (worker.status === 'ativo' || worker.status === 'conectando') continue
      if (this.restoreTimers.has(name)) continue
      try {
        if (await this._restore(name)) restored.push(name)
      } catch (err) {
        this.metricsState.restoreFailures += 1
        this.metricsState.lastError = err?.message || String(err)
        this._emit('workerRestoreFailed', { name, role: this.roster.get(name), error: err?.message || String(err) })
        this._scheduleRestore(name)
      }
    }
    return restored
  }

  startRestore () {
    if (!this.autoRestore || this.restoreTimer || this.stopped) return
    this.restoreTimer = setInterval(() => { this.restoreDue().catch(() => {}) }, this.restoreIntervalMs)
    this.restoreTimer.unref?.()
  }

  stopRestore () {
    if (this.restoreTimer) clearInterval(this.restoreTimer)
    this.restoreTimer = null
    for (const timer of this.restoreTimers.values()) clearTimeout(timer)
    this.restoreTimers.clear()
  }

  async create(role = 'ajudante', count = 1) {
    const normalized = this.normalizeRole(role)
    if (!normalized) throw new Error(`papel desconhecido: ${role}`)

    const capacity = this.capacity()
    if (capacity <= 0) throw new Error(`limite da colônia atingido (${this.maxBots} bots contando o orquestrador)`)
    const requested = Math.max(1, Math.min(Number(count) || 1, capacity))

    const created = []
    for (let i = 0; i < requested; i++) {
      const name = this.nextName(normalized)
      const bot = await this.createBot({ name, role: normalized })
      const worker = {
        name,
        role: normalized,
        bot,
        status: 'conectando',
        createdAt: Date.now(),
        failures: 0,
        restoreAttempts: 0,
        permanent: false,
        reconnecting: false,
        lastError: null
      }
      this.workers.set(name, worker)
      this.roster.set(name, normalized)
      created.push(worker)
      this._attach(worker)
    }
    return created
  }

  // Por padrão a lista do chat/painel mostra quem está de pé. `includeOffline`
  // é usado pela auditoria/telemetria para ver também o worker que caiu.
  list({ includeOffline = false } = {}) {
    return [...this.workers.values()]
      .filter((worker) => includeOffline || (!worker.permanent && worker.status !== 'desconectado'))
      .map(({ name, role, status, createdAt, bot, reconnecting, permanent, failures }) => ({
        name,
        role,
        status: permanent ? 'falha_permanente' : reconnecting ? 'reconectando' : (bot.colonyController?.state || status),
        task: bot.colonyController?.currentTask?.type || null,
        resource: bot.colonyController?.currentTask?.resource || null,
        createdAt,
        failures: failures || 0,
        permanent: Boolean(permanent)
      }))
  }

  byRole(role) {
    const normalized = this.normalizeRole(role)
    if (!normalized) return []
    return [...this.workers.values()].filter((worker) => worker.role === normalized)
  }

  get(name) {
    return this.workers.get(name) || null
  }

  remove(name) {
    const worker = this.workers.get(name)
    if (!worker) return false
    const timer = this.restoreTimers.get(name)
    if (timer) { clearTimeout(timer); this.restoreTimers.delete(name) }
    worker.permanent = true
    worker.bot.quit?.()
    this.workers.delete(name)
    this.roster.delete(name)
    return true
  }

  // Reabilita um worker marcado como falha permanente (comando/manual).
  resetWorker(name) {
    const worker = this.workers.get(name)
    if (!worker) return false
    worker.permanent = false
    worker.failures = 0
    worker.restoreAttempts = 0
    worker.lastError = null
    if (worker.status === 'falha_permanente') worker.status = 'desconectado'
    if (this.autoRestore && !this.stopped) this._scheduleRestore(name, 0)
    return true
  }

  stopAll() {
    this.stopped = true
    this.stopRestore()
    for (const worker of this.workers.values()) worker.bot.quit?.()
    this.workers.clear()
    this.roster.clear()
  }

  // Quantidade pretendida por papel, incluindo workers que caíram sem ser removidos.
  rosterCounts() {
    const counts = {}
    for (const role of this.roster.values()) counts[role] = (counts[role] || 0) + 1
    return counts
  }

  metrics() {
    const workers = [...this.workers.values()]
    return {
      maxBots: this.maxBots,
      workers: workers.length,
      active: workers.filter((worker) => worker.status === 'ativo').length,
      connecting: workers.filter((worker) => worker.status === 'conectando' || worker.status === 'reconectando').length,
      offline: workers.filter((worker) => worker.status === 'desconectado').length,
      permanent: workers.filter((worker) => worker.permanent).length,
      roster: this.roster.size,
      restorePending: this.restoreTimers.size,
      autoRestore: this.autoRestore,
      ...this.metricsState
    }
  }
}

module.exports = { BotManager, ROLE_ALIASES }