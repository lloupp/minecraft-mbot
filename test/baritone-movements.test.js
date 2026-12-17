const test = require('node:test')
const assert = require('node:assert/strict')
const { PROFILES, profileForRole, applyBaritoneProfile } = require('../lib/baritone-movements')

test('minerador tunela, construtor anda de andaime barato, resto é superfície', () => {
  assert.equal(profileForRole('minerador'), 'tunnel')
  assert.equal(profileForRole('construtor'), 'bridge')
  assert.equal(profileForRole('lenhador'), 'surface')
  assert.equal(profileForRole(''), 'surface')
})

test('perfis têm preços coerentes com a ideia do Baritone', () => {
  assert.equal(PROFILES.tunnel.canDig, true)
  assert.ok(PROFILES.tunnel.placeCost > PROFILES.bridge.placeCost)
  assert.equal(PROFILES.bridge.canDig, false)
  assert.equal(PROFILES.careful.maxDropDown, 1)
})

test('applyBaritoneProfile aplica o perfil inteiro e marca o nome', () => {
  const movements = { canDig: true, allowParkour: true }
  applyBaritoneProfile(movements, 'careful')
  assert.equal(movements.canDig, false)
  assert.equal(movements.allowParkour, false)
  assert.equal(movements.maxDropDown, 1)
  assert.equal(movements.profileName, 'careful')
})

test('perfil desconhecido cai pra surface', () => {
  const movements = { canDig: true }
  applyBaritoneProfile(movements, 'voar')
  assert.equal(movements.profileName, 'surface')
})
