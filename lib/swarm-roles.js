'use strict'

// Papéis do enxame no estilo do bot do Jesse (github.com/JesseRWeigel/mineflayer-chatgpt):
// cada bot tem um papel, um perfil de movimento e uma "coleira" territorial —
// a distância máxima da base em que ele trabalha antes de voltar sozinho.
// O orquestrador (bot principal) não tem coleira: ele é a base.

const ROLES = {
  explorador: { leash: 500, profile: 'surface', label: 'Atlas, o scout' },
  minerador: { leash: 250, profile: 'tunnel', label: 'Forge, minerador/fundidor' },
  lenhador: { leash: 150, profile: 'surface', label: 'lenhador' },
  fazendeiro: { leash: 100, profile: 'surface', label: 'Flora, fazendeiro' },
  construtor: { leash: 150, profile: 'bridge', label: 'Mason, construtor' },
  artesao: { leash: 150, profile: 'surface', label: 'artesão' },
  guarda: { leash: 300, profile: 'surface', label: 'Blade, guarda' },
  ajudante: { leash: 150, profile: 'surface', label: 'ajudante' },
  orquestrador: { leash: 0, profile: 'surface', label: 'orquestrador' }
}

const DEFAULT_LEASH = 200

function leashRadiusFor(role) {
  const def = ROLES[String(role || '').toLowerCase()]
  return def ? def.leash : DEFAULT_LEASH
}

function movementProfileFor(role) {
  const def = ROLES[String(role || '').toLowerCase()]
  return def ? def.profile : 'surface'
}

function horizontalDistance(a, b) {
  if (!a || !b) return null
  const dx = Number(a.x) - Number(b.x)
  const dz = Number(a.z) - Number(b.z)
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return null
  return Math.hypot(dx, dz)
}

// Ponto dentro da coleira mais próximo de `position` (cópia simples {x,y,z}).
function clampToLeash(position, anchor, radius) {
  const out = { x: Number(position.x), y: Number(position.y), z: Number(position.z) }
  const r = Number(radius)
  if (!anchor || !Number.isFinite(r) || r <= 0) return out
  const dx = out.x - Number(anchor.x)
  const dz = out.z - Number(anchor.z)
  const dist = Math.hypot(dx, dz)
  if (!Number.isFinite(dist) || dist <= r || dist === 0) return out
  const scale = r / dist
  out.x = Number(anchor.x) + dx * scale
  out.z = Number(anchor.z) + dz * scale
  return out
}

// --- Baú categorizado (ideia do stash do Jesse, adaptada às nossas categorias
// do DemandPlanner). Categoria exclusiva por nome de item. ---
const FOOD = new Set([
  'bread', 'baked_potato', 'potato', 'carrot', 'beetroot', 'apple',
  'sweet_berries', 'glow_berries', 'beef', 'porkchop', 'mutton', 'rabbit',
  'chicken', 'cod', 'salmon', 'cooked_beef', 'cooked_porkchop', 'cooked_chicken',
  'cooked_mutton', 'cooked_rabbit', 'cooked_cod', 'cooked_salmon',
  'beetroot_soup', 'mushroom_stew', 'rabbit_stew', 'pumpkin_pie', 'melon_slice',
  'cookie', 'cake', 'dried_kelp'
])
const TOOL_SUFFIX = ['_pickaxe', '_axe', '_sword', '_shovel', '_hoe']
const ARMOR_SUFFIX = ['_helmet', '_chestplate', '_leggings', '_boots']

function stashCategory(name) {
  const n = String(name || '')
  if (TOOL_SUFFIX.some((s) => n.endsWith(s)) || ARMOR_SUFFIX.some((s) => n.endsWith(s)) || n === 'bow' || n === 'shield' || n === 'crossbow') return 'tools'
  if (FOOD.has(n) || n.startsWith('cooked_')) return 'food'
  if (n === 'coal' || n === 'charcoal' || n === 'coal_block' || n === 'lava_bucket' || n === 'blaze_rod' || n === 'dried_kelp_block') return 'fuel'
  if (n.includes('iron') || n === 'raw_copper' || n === 'copper_ingot') return 'iron'
  if (n.endsWith('_log') || n.endsWith('_stem') || n.endsWith('_planks') || n === 'stick') return 'wood'
  if (['cobblestone', 'stone', 'deepslate', 'cobbled_deepslate', 'dirt', 'gravel', 'andesite', 'diorite', 'granite', 'tuff', 'blackstone', 'furnace', 'crafting_table', 'chest'].includes(n)) return 'building'
  return 'other'
}

function categorizeStock(stock = {}) {
  const out = { food: 0, wood: 0, fuel: 0, iron: 0, building: 0, tools: 0, other: 0 }
  for (const [name, count] of Object.entries(stock || {})) {
    out[stashCategory(name)] += Number(count) || 0
  }
  return out
}

// --- Melhor armadura que o bot já tem (reflexo sem LLM do enxame do Jesse) ---
const ARMOR_TIER = { leather: 1, turtle: 2, gold: 2, chainmail: 3, iron: 4, diamond: 5, netherite: 6 }
const ARMOR_SLOTS = [
  { suffix: '_helmet', dest: 'head' },
  { suffix: '_chestplate', dest: 'torso' },
  { suffix: '_leggings', dest: 'legs' },
  { suffix: '_boots', dest: 'feet' }
]

function armorTier(name) {
  const material = String(name || '').split('_')[0]
  return ARMOR_TIER[material] || 0
}

// Recebe nomes de itens do inventário; devolve {head|torso|legs|feet: nome} com o melhor de cada slot.
function bestArmorBySlot(itemNames = []) {
  const out = {}
  for (const name of itemNames) {
    const slot = ARMOR_SLOTS.find((s) => String(name).endsWith(s.suffix))
    if (!slot) continue
    if (!out[slot.dest] || armorTier(name) > armorTier(out[slot.dest])) out[slot.dest] = name
  }
  return out
}

module.exports = {
  ROLES,
  DEFAULT_LEASH,
  leashRadiusFor,
  movementProfileFor,
  horizontalDistance,
  clampToLeash,
  stashCategory,
  categorizeStock,
  armorTier,
  bestArmorBySlot
}
