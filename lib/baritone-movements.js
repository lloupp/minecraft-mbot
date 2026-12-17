'use strict'

// Perfis de movimento estilo Baritone/MinePilot sobre o mineflayer-pathfinder.
//
// Referência: minepilot (github.com/lunarjjo/minepilot) — lá o A* próprio
// precifica quebrar e colocar bloco com penalidades do Baritone
// (blockBreakAdditionalPenalty / blockPlacementPenalty). Aqui fazemos o
// equivalente com o que o pathfinder já expõe: canDig + digCost/placeCost
// por perfil. Quem tunela paga barato pra cavar e caro pra colocar; quem
// constrói o oposto; quem só anda não cava atalho por construção alheia.

const PROFILES = {
  // Seguir o dono / fugir: nada de cavar, descer pouco, colocar bloco custa caro.
  careful: {
    canDig: false, allow1by1towers: false, allowParkour: false, allowSprinting: true,
    maxDropDown: 1, digCost: 10, placeCost: 6, liquidCost: 3
  },
  // Andar natural em superfície: pula 1 bloco, sobe empilhando se preso, não cava.
  surface: {
    canDig: false, allow1by1towers: true, allowParkour: true, allowSprinting: true,
    maxDropDown: 4, digCost: 8, placeCost: 4, liquidCost: 2
  },
  // Mineração: cava através de terra/pedra quando compensa (como o Baritone
  // tunelando), mas evita gastar bloco à toa.
  tunnel: {
    canDig: true, allow1by1towers: true, allowParkour: false, allowSprinting: true,
    maxDropDown: 4, digCost: 1, placeCost: 8, liquidCost: 3
  },
  // Construção: colocar bloco é barato (andaime/ponte), cavar é proibido —
  // a obra em si cava explicitamente com bot.dig onde o projeto manda.
  bridge: {
    canDig: false, allow1by1towers: false, allowParkour: true, allowSprinting: true,
    maxDropDown: 4, digCost: 8, placeCost: 1, liquidCost: 1
  }
}

function profileForRole(role) {
  switch (String(role || '').toLowerCase()) {
    case 'minerador': return 'tunnel'
    case 'construtor': return 'bridge'
    default: return 'surface'
  }
}

function applyBaritoneProfile(movements, profileName) {
  const profile = PROFILES[profileName] || PROFILES.surface
  for (const [key, value] of Object.entries(profile)) movements[key] = value
  movements.profileName = profileName in PROFILES ? profileName : 'surface'
  return movements
}

module.exports = { PROFILES, profileForRole, applyBaritoneProfile }
