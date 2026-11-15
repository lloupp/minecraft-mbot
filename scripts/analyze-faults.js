#!/usr/bin/env node
// Reconstrói a linha do tempo de logs/bot-run.log por marcador de sessão e
// quantifica os modos de falha perseguidos. Uso:
//   node scripts/analyze-faults.js [arquivo]
// Saída: JSON em stdout (mesmo formato parseado no relatório de verificação).
const fs = require('node:fs')
const path = require('node:path')

const file = process.argv[2] || path.join(__dirname, '..', 'logs', 'bot-run.log')
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
const marks = []
for (let i = 0; i < lines.length; i++) {
  if (lines[i].startsWith('=====') && lines[i].includes('iniciando index.js')) marks.push(i)
}

const stamp = (line) => {
  const match = /(\d{4}-\d\d-\d\dT[\d:.]+Z)/.exec(line)
  return match ? Date.parse(match[1]) : null
}
const count = (body, needle) => body.reduce((sum, line) => sum + (line.includes(needle) ? 1 : 0), 0)
const countRe = (body, re) => body.reduce((sum, line) => sum + (re.test(line) ? 1 : 0), 0)

const sessions = marks.map((start, index) => {
  const end = index + 1 < marks.length ? marks[index + 1] : lines.length
  const body = lines.slice(start, end)
  const startedAt = stamp(lines[start])
  const nextAt = index + 1 < marks.length ? stamp(lines[marks[index + 1]]) : null
  return {
    session: index + 1,
    start: (lines[start].split(' iniciando')[0] || '').replace('===== ', '').trim(),
    lines: body.length,
    durationS: startedAt && nextAt ? Math.round((nextAt - startedAt) / 1000) : null,
    path_failed: count(body, 'PATH_FAILED'),
    timeout: countRe(body, /[Tt]imeout/),
    caminho_demorou: count(body, 'caminho demorou demais'),
    demorei_estoque: count(body, 'demorei demais para chegar ao estoque'),
    baus_cheios: count(body, 'baús cheios'),
    ferro_nao_guardei: count(body, '[ferro] não guardei'),
    expulso: count(body, 'expulso'),
    socket_closed: body.some((line) => line.includes('socketClosed')),
    server_shutdown: body.some((line) => line.includes('server_shutdown')),
    sem_servidor: body.some((line) => line.includes('Nenhum servidor Minecraft encontrado'))
  }
})

const totals = sessions.reduce((acc, session) => {
  for (const key of ['lines', 'path_failed', 'timeout', 'caminho_demorou', 'demorei_estoque', 'baus_cheios', 'ferro_nao_guardei', 'expulso']) {
    acc[key] += session[key]
  }
  acc.durationS += session.durationS || 0
  return acc
}, { lines: 0, path_failed: 0, timeout: 0, caminho_demorou: 0, demorei_estoque: 0, baus_cheios: 0, ferro_nao_guardei: 0, expulso: 0, durationS: 0 })

const report = {
  file,
  sessions: sessions.length,
  totals,
  lastSession: sessions.at(-1) || null,
  longest: sessions.reduce((best, session) => (!best || (session.durationS || 0) > (best.durationS || 0) ? session : best), null),
  topPathFailed: [...sessions].sort((a, b) => b.path_failed - a.path_failed).slice(0, 5),
  fastDeaths: sessions.filter((session) => session.sem_servidor)
}
process.stdout.write(JSON.stringify(report, null, 2) + '\n')