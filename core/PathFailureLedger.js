// Registro de falhas de caminho (PATH_FAILED) com TTL e limite de tentativas.
// Sem isso, um alvo inalcançável é repetido para sempre (o log de 28/10 mostra
// centenas de "caminho demorou demais" no mesmo trajeto). O registro transforma
// a falha em decisão: tentar de novo, trocar de alvo, marcar inalcançável por
// um TTL ou desistir da tarefa com motivo.
//
// É um relógio puro: `now` é injetável e nada aqui conhece Mineflayer.

const DEFAULT_MAX_ATTEMPTS = 3
const DEFAULT_TTL_MS = 5 * 60 * 1000

class PathFailureLedger {
  constructor ({ maxAttempts = DEFAULT_MAX_ATTEMPTS, ttlMs = DEFAULT_TTL_MS, now = () => Date.now() } = {}) {
    this.maxAttempts = Math.max(1, Number(maxAttempts) || DEFAULT_MAX_ATTEMPTS)
    this.ttlMs = Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS)
    this.now = now
    this.entries = new Map()
  }

  key (prefix, target) {
    return `${prefix}:${typeof target === 'string' ? target : JSON.stringify(target)}`
  }

  // Retorna o registro atual sem criar.
  get (key) {
    return this.entries.get(key) || null
  }

  isBlocked (key, at = this.now()) {
    const entry = this.entries.get(key)
    return Boolean(entry && entry.blockedUntil && entry.blockedUntil > at)
  }

  // Próxima decisão recomendada para uma chave, sem registrar nada.
  decisionFor (key, { alternateTargetCandidateObserved = false } = {}) {
    const entry = this.entries.get(key)
    const attempts = entry?.attempts || 0
    if (this.isBlocked(key)) return 'mark_unreachable'
    if (attempts >= this.maxAttempts) return 'give_up'
    if (attempts >= this.maxAttempts - 1 && alternateTargetCandidateObserved) return 'switch_target'
    if (attempts >= 1) return 'retry_target'
    return 'try_target'
  }

  // Registra uma falha. `code` e `message` ficam no histórico para auditoria.
  record (key, { code = 'PATH_FAILED', message = null, alternateTargetCandidateObserved = false, at = this.now() } = {}) {
    const previous = this.entries.get(key)
    const attempts = (previous?.attempts || 0) + 1
    const blocked = attempts >= this.maxAttempts
    const entry = {
      key,
      attempts,
      lastCode: code,
      lastMessage: message,
      lastAt: at,
      blockedUntil: blocked ? at + this.ttlMs : null,
      history: [...(previous?.history || []), { code, message, at }].slice(-10)
    }
    this.entries.set(key, entry)
    return {
      attempts,
      blocked,
      blockedUntil: entry.blockedUntil,
      decision: this.decisionFor(key, { alternateTargetCandidateObserved }),
      alternateTargetCandidateObserved
    }
  }

  // Sucesso limpa a chave: o próximo pedido começa do zero.
  clear (key) {
    return this.entries.delete(key)
  }

  // Limpa entradas expiradas. Retorna quantas saíram.
  prune (at = this.now()) {
    let removed = 0
    for (const [key, entry] of this.entries) {
      const expired = entry.blockedUntil && entry.blockedUntil <= at
      const stale = !entry.blockedUntil && at - entry.lastAt > this.ttlMs
      if (expired || stale) { this.entries.delete(key); removed++ }
    }
    return removed
  }

  snapshot () {
    const out = {}
    for (const [key, entry] of this.entries) out[key] = { ...entry, history: [...entry.history] }
    return { version: 1, maxAttempts: this.maxAttempts, ttlMs: this.ttlMs, entries: out }
  }

  restore (snapshot) {
    this.entries.clear()
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.entries) return this
    for (const [key, entry] of Object.entries(snapshot.entries)) {
      if (!entry || !Number.isInteger(entry.attempts)) continue
      this.entries.set(key, {
        key,
        attempts: entry.attempts,
        lastCode: entry.lastCode || 'PATH_FAILED',
        lastMessage: entry.lastMessage || null,
        lastAt: Number(entry.lastAt) || this.now(),
        blockedUntil: Number(entry.blockedUntil) || null,
        history: Array.isArray(entry.history) ? entry.history.slice(-10) : []
      })
    }
    return this
  }

  summary () {
    const entries = [...this.entries.values()]
    return {
      tracked: entries.length,
      blocked: entries.filter((entry) => entry.blockedUntil && entry.blockedUntil > this.now()).length,
      maxAttempts: this.maxAttempts,
      ttlMs: this.ttlMs
    }
  }
}

module.exports = { PathFailureLedger, DEFAULT_MAX_ATTEMPTS, DEFAULT_TTL_MS }