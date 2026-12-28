import test from 'node:test'
import assert from 'node:assert/strict'
import { createOffRouteDetector } from '../src/utils/offRoute.js'
import { metresBetween } from '../src/utils/geo.js'
import { buildValhallaNavigationState, voiceLine, maneuverTimeline } from '../src/utils/valhallaNavigation.js'
import { pickEnglishVoice } from '../src/utils/navigationVoice.js'

test('off-route: requires three reliable readings', () => {
  const detector = createOffRouteDetector({ maxAccuracyMetres: 50 })
  const point = { lat: 14.45, lon: 75.91 }
  const routePoint = { lat: 14.451, lon: 75.912 }
  const distance = 120
  let last
  for (let i = 0; i < 2; i += 1) {
    last = detector.addFix({ point, accuracy: 10, distanceToRoute: distance, metresBetween })
    assert.equal(last.reroute, false)
  }
  last = detector.addFix({ point, accuracy: 10, distanceToRoute: distance, metresBetween })
  assert.equal(last.reroute, true)
})

test('off-route: a weak fix never triggers a reroute', () => {
  const detector = createOffRouteDetector({ maxAccuracyMetres: 50 })
  const point = { lat: 14.45, lon: 75.91 }
  for (let i = 0; i < 5; i += 1) {
    const result = detector.addFix({ point, accuracy: 200, distanceToRoute: 200, metresBetween })
    assert.equal(result.reroute, undefined)
    assert.equal(result.skipReason, 'accuracy')
  }
})

test('off-route: cooldown stops a second reroute', () => {
  const detector = createOffRouteDetector({ cooldownMs: 1000 })
  const point = { lat: 14.45, lon: 75.91 }
  for (let i = 0; i < 3; i += 1) {
    detector.addFix({ point, accuracy: 10, distanceToRoute: 120, metresBetween })
  }
  const second = detector.addFix({ point, accuracy: 10, distanceToRoute: 120, metresBetween })
  assert.equal(second.reroute, false)
  assert.equal(second.cooling, true)
})

test('valhalla: progress and next maneuver', () => {
  const route = {
    distanceMeters: 1000,
    durationSeconds: 120,
    geometry: [
      { lat: 14.45, lon: 75.91 },
      { lat: 14.46, lon: 75.915 },
      { lat: 14.47, lon: 75.92 },
    ],
    maneuvers: [
      { typeName: 'start-right', icon: 'right', instruction: 'Drive south.', streetNames: [], distanceMeters: 200 },
      { typeName: 'left', icon: 'left', instruction: 'Turn left onto X.', streetNames: ['X'], distanceMeters: 500 },
      { typeName: 'destination', icon: 'arrive', instruction: 'Arrive.', streetNames: [], distanceMeters: 300 },
    ],
  }
  const nav = buildValhallaNavigationState({ route, position: { lat: 14.45, lon: 75.91 } })
  assert.ok(nav)
  assert.ok(nav.nextManeuver)
  assert.equal(nav.nextManeuver.maneuver.typeName, 'left')
  assert.ok(nav.nextManeuver.distanceMeters >= 0)
  assert.equal(nav.completed, false)
})

test('valhalla: voice line early and final', () => {
  const maneuver = { typeName: 'left', icon: 'left', instruction: 'Turn left onto X.', streetNames: ['X'] }
  const early = voiceLine(maneuver, 250, 'early')
  const final = voiceLine(maneuver, 60, 'final')
  assert.match(early, /In .* turn left onto X\./i)
  assert.equal(final, 'Turn left onto X now.')
})

test('valhalla: arrival voice', () => {
  const maneuver = { typeName: 'destination', icon: 'arrive', instruction: 'Arrive.', streetNames: [] }
  assert.equal(voiceLine(maneuver, 200, 'early'), 'Your stop is 200 metres ahead.')
  assert.equal(voiceLine(maneuver, 30, 'final'), 'You have arrived at your stop.')
})

test('valhalla: empty maneuvers give no navigation state', () => {
  assert.equal(buildValhallaNavigationState({ route: { maneuvers: [] }, position: null }), null)
})

test('maneuver timeline scales to the reported total', () => {
  const maneuvers = [
    { distanceMeters: 100 },
    { distanceMeters: 100 },
  ]
  const { line, total } = maneuverTimeline(maneuvers, 240)
  assert.equal(total, 240)
  assert.equal(line[0].startMeters, 0)
  assert.equal(line[1].startMeters, 120)
})

test('voice: picks en-IN first', () => {
  const voices = [
    { name: 'English (United States)', lang: 'en-US' },
    { name: 'English (India)', lang: 'en-IN' },
  ]
  const picked = pickEnglishVoice(voices)
  assert.equal(picked.lang, 'en-IN')
})
