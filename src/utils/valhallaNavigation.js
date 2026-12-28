/**
 * Turns a Valhalla navigation route into what the screen and the voice need.
 *
 * Every instruction, road name and maneuver distance comes from Valhalla's own
 * maneuver list. The device position is only projected onto the real route line
 * to know how far the driver has come. When the engine sends nothing, the screen
 * says so instead of inventing a direction.
 */
import { distanceAlongPolyline } from './geo.js'
import { spokenDistance } from './navigation.js'

/** Maneuvers that carry no instruction, so they are never announced. */
const QUIET_TYPES = new Set(['continue', 'becomes', 'none', 'start-right', 'start-left'])

export function isGuidanceManeuver(maneuver) {
  if (!maneuver) return false
  if (QUIET_TYPES.has(maneuver.typeName)) return false
  return Boolean(maneuver.instruction || (maneuver.streetNames?.length ?? 0) > 0)
}

/** Text for a maneuver: Valhalla's own words, or a plain fallback from its data. */
export function instructionText(maneuver) {
  if (!maneuver) return ''
  const text = String(maneuver.instruction ?? '').trim()
  if (text) return text
  const road = maneuver.streetNames?.[0]
  if (maneuver.icon === 'arrive') return 'Arrive at your stop'
  if (maneuver.icon === 'roundabout' && maneuver.roundaboutExit) {
    return `At the roundabout, take exit ${maneuver.roundaboutExit}${road ? ` onto ${road}` : ''}`
  }
  return road ? `Continue on ${road}` : 'Continue'
}

function stripPeriod(text) {
  return String(text ?? '')
    .trim()
    .replace(/[.!]+$/, '')
}

function lowerFirst(text) {
  return text ? text[0].toLowerCase() + text.slice(1) : text
}

/**
 * The sentence the voice says for one maneuver.
 * phase 'early' = a warning, 'final' = the action now.
 */
export function voiceLine(maneuver, distanceMetres, phase) {
  const text = instructionText(maneuver)
  if (!text) return ''
  if (maneuver?.icon === 'arrive') {
    return phase === 'final'
      ? 'You have arrived at your stop.'
      : `Your stop is ${spokenDistance(distanceMetres)} ahead.`
  }
  if (phase === 'final') return `${stripPeriod(text)} now.`
  const spoken = spokenDistance(distanceMetres)
  if (!spoken) return `${stripPeriod(text)}.`
  return `In ${spoken}, ${lowerFirst(stripPeriod(text))}.`
}

/**
 * Adds the running distance of every maneuver along the route.
 *
 * Valhalla's maneuver length is the road distance to the next maneuver, so the
 * sums give the same ruler as the total route distance. Small differences are
 * scaled away, never invented.
 */
export function maneuverTimeline(maneuvers, totalDistanceMeters) {
  if (!Array.isArray(maneuvers) || maneuvers.length === 0) return { line: [], total: 0 }
  let running = 0
  const line = maneuvers.map((maneuver, index) => {
    const length = Number.isFinite(Number(maneuver.distanceMeters))
      ? Math.max(0, Number(maneuver.distanceMeters))
      : 0
    const entry = {
      maneuver,
      index,
      startMeters: running,
      endMeters: running + length,
      guidance: isGuidanceManeuver(maneuver),
    }
    running += length
    return entry
  })

  const reported = Number(totalDistanceMeters)
  const total = Number.isFinite(reported) && reported > 0 ? reported : running
  const scale = running > 0 && total > 0 ? total / running : 1
  if (scale !== 1) {
    for (const entry of line) {
      entry.startMeters *= scale
      entry.endMeters *= scale
    }
  }
  return { line, total }
}

/**
 * Progress, the next real maneuver and what is left of the journey.
 * Returns null when the route has no maneuvers, so the screen can say that
 * turn-by-turn guidance is unavailable instead of showing a guess.
 */
export function buildValhallaNavigationState({ route, position, now = Date.now() }) {
  if (!route || !Array.isArray(route.maneuvers) || route.maneuvers.length === 0) return null

  const { line, total } = maneuverTimeline(route.maneuvers, route.distanceMeters)
  if (line.length === 0) return null

  const geometry = Array.isArray(route.geometry) ? route.geometry : []
  const hasPosition =
    position && Number.isFinite(Number(position.lat)) && Number.isFinite(Number(position.lon))

  let progress = 0
  if (hasPosition && geometry.length > 1) {
    const measured = distanceAlongPolyline(
      { lat: Number(position.lat), lon: Number(position.lon) },
      geometry,
    )
    if (Number.isFinite(measured)) progress = measured
  }
  progress = Math.max(0, Math.min(progress, total))

  // The next maneuver is the next one ahead that asks for an action. A fix that
  // jumps past one maneuver does not skip the following instruction.
  let nextEntry = null
  for (const entry of line) {
    if (!entry.guidance) continue
    if (entry.startMeters <= progress + 1) continue
    nextEntry = entry
    break
  }
  // At the end of the line the last guidance maneuver is the arrival.
  if (!nextEntry) {
    const last = [...line].reverse().find((entry) => entry.guidance)
    if (last && last.startMeters <= progress + 1) nextEntry = null
  }

  const remainingMeters = Math.max(0, total - progress)
  const reportedDuration = Number(route.durationSeconds)
  const remainingSeconds =
    Number.isFinite(reportedDuration) && total > 0
      ? (remainingMeters / total) * reportedDuration
      : 0

  const currentRoad =
    [...line].reverse().find((entry) => entry.startMeters <= progress + 1)?.maneuver
      ?.streetNames?.[0] ?? ''

  return {
    available: true,
    hasPosition,
    progressMeters: progress,
    remainingMeters,
    remainingSeconds,
    etaMs: now + remainingSeconds * 1000,
    currentRoad,
    nextManeuver: nextEntry
      ? {
          index: nextEntry.index,
          maneuver: nextEntry.maneuver,
          distanceMeters: Math.max(0, nextEntry.startMeters - progress),
          icon: nextEntry.maneuver.icon || 'straight',
          text: instructionText(nextEntry.maneuver),
        }
      : null,
    completed: total > 0 && progress >= total - 1,
    maneuvers: line,
  }
}

/** Announcement distances, made longer at speed and on fast roads. */
export function announceDistances(speedMetresPerSecond) {
  const speed = Number.isFinite(speedMetresPerSecond) ? Math.max(0, speedMetresPerSecond) : 0
  const early = Math.min(600, Math.max(300, speed * 12))
  const final = Math.min(150, Math.max(80, speed * 4))
  return { early, final }
}
