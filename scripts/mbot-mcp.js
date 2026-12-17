#!/usr/bin/env node
'use strict'

// Cliente MCP (stdio, newline-delimited JSON-RPC):
// {
//   "mcpServers": {
//     "minecraft-mbot": {
//       "command": "node",
//       "args": ["<absoluto>/minecraft-mbot/scripts/mbot-mcp.js"],
//       "env": { "MBOT_TOOL_API_URL": "http://127.0.0.1:3091" }
//     }
//   }
// }
// Fala apenas com a Tool API local; não inicia o bot, não injeta chat e não
// sinaliza Julia/Laya. Nada é escrito no stdout além das respostas JSON-RPC.

const { parseToolApiUrl, readTimeouts, createMbotMcp, serveStdio } = require('../lib/mbot-mcp')

function abort(message) {
  console.error('[mbot-mcp] ' + message)
  process.exit(1)
}

function resolveToolApiUrl() {
  const configured = process.env.MBOT_TOOL_API_URL
  if (configured) return configured
  const raw = process.env.MBOT_TOOL_API_PORT || '3091'
  if (!/^[0-9]+$/.test(raw)) abort('tool_api_url_invalid')
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) abort('tool_api_url_invalid')
  return `http://127.0.0.1:${port}`
}

let target
let timeouts
try {
  target = parseToolApiUrl(resolveToolApiUrl())
  timeouts = readTimeouts(process.env)
} catch (error) {
  abort(error.message)
}

const mcp = createMbotMcp({
  toolApiUrl: target.href,
  readTimeoutMs: timeouts.readTimeoutMs,
  actionTimeoutMs: timeouts.actionTimeoutMs,
  onCall: ({ name, worker }) => console.error(`[mbot-mcp] call ${name} worker=${worker || '-'}`)
})

console.error('[mbot-mcp] stdio ready tool_api=' + target.href)

process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))

serveStdio({ input: process.stdin, output: process.stdout, mcp })
  .then(() => process.exit(0))
  .catch(error => {
    console.error('[mbot-mcp] ' + String(error?.message ?? error))
    process.exit(1)
  })
