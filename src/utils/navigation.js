/**
 * Turn-by-turn guidance helpers.
 *
 * Every instruction comes from the routing engine's own steps (OSRM maneuver
 * type, modifier, road name, distance). Distances to the next maneuver are
 * measured from the device position along the real route line. Nothing is
 * invented: when a route has no steps, no instruction is produced.
 */
import { distanceAlongPolyline, pointAlongPolyline } from './geo.js'

const TURN_TYPES = new Set([
  'turn',
  'end of road',
  'fork',
  'merge',
  'on ramp',
  'off ramp',
  'roundabout',
  'rotary',
  'roundabout turn',
  'exit roundabout',
  'exit rotary',
  'arrive',
])

const SIDE_TEXT = {
  left: 'Turn left',
  right: 'Turn right',
  'slight left': 'Keep left',
  'slight right': 'Keep right',
  'sharp left': 'Turn sharp left',
  'sharp right': 'Turn sharp right',
  uturn: 'Make a U-turn',
  straight: 'Go straight',
}

/** True when a step tells the driver to do something (not just carry on). */
export function isInstructionStep(step) {
  const type = step?.type
  if (!type) return false
  if (type === 'arrive') return true
  if (!TURN_TYPES.has(type)) return false
  if (type === 'turn' && (!step.modifier || step.modifier === 'straight')) return false
  return true
}

function iconForModifier(modifier) {
  if (modifier === 'left' || modifier === 'sharp left') return 'left'
  if (modifier === 'slight left') return 'slight-left'
  if (modifier === 'right' || modifier === 'sharp right') return 'right'
  if (modifier === 'slight right') return 'slight-right'
  if (modifier === 'uturn') return 'uturn'
  return 'straight'
}

function roadName(step) {
  return String(step?.name ?? '').trim()
}

function onto(road) {
  return road ? ` onto ${road}` : ''
}

/** Text and arrow kind for one routing step. */
export function instructionFor(step) {
  const type = step?.type ?? ''
  const modifier = step?.modifier ?? ''
  const road = roadName(step)
  const extra = onto(road)

  if (type === 'arrive') {
    return { icon: 'arrive', text: 'Arrive at your stop' }
  }
  if (type === 'depart') {
    return { icon: 'straight', text: road ? `Head along ${road}` : 'Start your journey' }
  }
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn') {
    const exit = Number.isInteger(step?.exit) ? step.exit : null
    return {
      icon: 'roundabout',
      text: exit
        ? `At the roundabout, take exit ${exit}${extra}`
        : `Enter the roundabout${extra}`,
    }
  }
  if (type === 'exit roundabout' || type === 'exit rotary') {
    return {
      icon: SIDE_TEXT[modifier] ? iconForModifier(modifier) : 'roundabout',
      text: SIDE_TEXT[modifier] ? `${SIDE_TEXT[modifier]}${extra}` : `Leave the roundabout${extra}`,
    }
  }
  if (type === 'end of road') {
    if (modifier === 'left') return { icon: 'left', text: `At the end of the road, turn left${extra}` }
    if (modifier === 'right') return { icon: 'right', text: `At the end of the road, turn right${extra}` }
    return { icon: 'straight', text: `At the end of the road, continue${extra}` }
  }
  if (type === 'fork') {
    if (modifier.includes('left')) return { icon: iconForModifier(modifier), text: `Keep left${extra}` }
    if (modifier.includes('right')) return { icon: iconForModifier(modifier), text: `Keep right${extra}` }
    return { icon: 'straight', text: `Take the fork${extra}` }
  }
  if (type === 'merge') {
    if (modifier.includes('left')) return { icon: iconForModifier(modifier), text: `Merge left${extra}` }
    if (modifier.includes('right')) return { icon: iconForModifier(modifier), text: `Merge right${extra}` }
    return { icon: 'straight', text: `Merge${extra}` }
  }
  if (type === 'on ramp') {
    return { icon: iconForModifier(modifier), text: `Take the ramp${extra}` }
  }
  if (type === 'off ramp') {
    return { icon: iconForModifier(modifier), text: `Take the exit${extra}` }
  }
  if (type === 'new name' || type === 'continue' || type === 'notification') {
    const base = SIDE_TEXT[modifier] && modifier !== 'straight' ? SIDE_TEXT[modifier] : 'Continue'
    return {
      icon: iconForModifier(modifier),
      text: road ? `${base} on ${road}` : base,
    }
  }
  const base = SIDE_TEXT[modifier] ?? 'Continue'
  return { icon: iconForModifier(modifier), text: `${base}${extra}` }
}

/** Rounds a distance to something natural to hear. */
export function spokenDistance(metres) {
  if (!Number.isFinite(metres)) return ''
  if (metres >= 1000) {
    const kilometres = metres / 1000
    const rounded = kilometres >= 5 ? Math.round(kilometres) : Math.round(kilometres * 10) / 10
    return `${rounded} kilometre${rounded === 1 ? '' : 's'}`
  }
  if (metres >= 100) return `${Math.max(100, Math.round(metres / 50) * 50)} metres`
  return `${Math.max(10, Math.round(metres / 10) * 10)} metres`
}

function lowerFirst(text) {
  return text ? text[0].toLowerCase() + text.slice(1) : text
}

/**
 * What the voice assistant says, and when.
 * phase 'far' gives a warning ("In 200 metres, turn left."), 'near' the action.
 */
export function voicePrompt(step, distanceMetres, phase) {
  const isArrive = step?.type === 'arrive'
  const spoken = spokenDistance(distanceMetres)

  if (isArrive) {
    return phase === 'near'
      ? 'You have arrived at your stop.'
      : `Your stop is ${spoken} ahead.`
  }

  const { text } = instructionFor(step)
  if (phase === 'near') return `${text} now.`
  return `In ${spoken}, ${lowerFirst(text)}.`
}

/** 250 m, 1.2 km, 12 km */
export function formatNavDistance(metres) {
  if (!Number.isFinite(metres)) return '—'
  if (metres < 1000) {
    const rounded = metres >= 100 ? Math.round(metres / 10) * 10 : Math.round(metres)
    return `${rounded} m`
  }
  const kilometres = metres / 1000
  return `${kilometres.toFixed(kilometres < 10 ? 1 : 0)} km`
}

/** 45 s, 12 min, 1 h 5 min */
export function formatNavDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/** Clock time for the arrival estimate, e.g. 14:32 */
export function formatEta(etaMs) {
  if (!Number.isFinite(etaMs)) return '—'
  const date = new Date(etaMs)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

/** Heading in degrees (clockwise from north) along the route line at a distance. */
export function headingAlongRoute(geometry, metres) {
  if (!Array.isArray(geometry) || geometry.length < 2) return null
  const point = pointAlongPolyline(geometry, metres)
  if (!point || !Number.isFinite(point.heading)) return null
  return ((point.heading * 180) / Math.PI + 360) % 360
}

/**
 * Current position along the route, the next real maneuver and the remaining
 * distance/time. Distances come from the routing steps and the route line;
 * the device position is only projected onto that line.
 */
export function buildNavigationState({
  steps,
  geometry,
  totalDistanceMeters,
  totalDurationSeconds,
  position,
  now = Date.now(),
}) {
  if (!Array.isArray(steps) || steps.length === 0) return null

  let runningDistance = 0
  let runningDuration = 0
  const line = steps.map((step, index) => {
    const stepDistance = Number.isFinite(Number(step.distanceMeters))
      ? Math.max(0, Number(step.distanceMeters))
      : 0
    const stepDuration = Number.isFinite(Number(step.durationSeconds))
      ? Math.max(0, Number(step.durationSeconds))
      : 0
    const entry = {
      ...step,
      index,
      startMeters: runningDistance,
      endMeters: runningDistance + stepDistance,
      endSeconds: runningDuration + stepDuration,
    }
    runningDistance += stepDistance
    runningDuration += stepDuration
    return entry
  })

  const stepsDistance = runningDistance
  const reportedDistance = Number(totalDistanceMeters)
  const total =
    Number.isFinite(reportedDistance) && reportedDistance > 0 ? reportedDistance : stepsDistance
  const hasPosition =
    position && Number.isFinite(Number(position.lat)) && Number.isFinite(Number(position.lon))

  let progress = 0
  if (hasPosition && Array.isArray(geometry) && geometry.length > 1) {
    const measured = distanceAlongPolyline(
      { lat: Number(position.lat), lon: Number(position.lon) },
      geometry,
    )
    if (Number.isFinite(measured)) progress = measured
  }
  progress = Math.max(0, Math.min(progress, total))

  // The route line and the sum of the step distances describe the same road
  // stretch; scale slightly so both use one ruler.
  const scale = total > 0 && stepsDistance > 0 ? stepsDistance / total : 1
  const stepProgress = Math.min(stepsDistance, progress * scale)
  const remainingMeters = Math.max(0, total - progress)

  let currentIndex = 0
  for (let index = 0; index < line.length; index += 1) {
    if (line[index].startMeters <= stepProgress) currentIndex = index
    else break
  }
  const current = line[currentIndex]
  const currentLength = current.endMeters - current.startMeters
  const fraction = currentLength > 0 ? (stepProgress - current.startMeters) / currentLength : 1
  const currentStartSeconds = currentIndex > 0 ? line[currentIndex - 1].endSeconds : 0
  const currentStepDuration = Math.max(0, current.endSeconds - currentStartSeconds)
  let remainingSeconds = currentStepDuration * (1 - Math.max(0, Math.min(1, fraction)))
  for (let index = currentIndex + 1; index < line.length; index += 1) {
    remainingSeconds += Math.max(0, line[index].endSeconds - line[index - 1].endSeconds)
  }
  // The route's reported duration can include a road-condition delay, so keep
  // the step proportions but scale them to that real total.
  const reportedDuration = Number(totalDurationSeconds)
  if (Number.isFinite(reportedDuration) && reportedDuration > 0 && runningDuration > 0) {
    remainingSeconds *= reportedDuration / runningDuration
  }
  if (!Number.isFinite(remainingSeconds)) remainingSeconds = 0
  if (hasPosition && progress >= total - 0.5) remainingSeconds = 0

  let nextIndex = -1
  for (let index = 0; index < line.length; index += 1) {
    if (line[index].startMeters <= stepProgress + 1) continue
    if (!isInstructionStep(line[index])) continue
    nextIndex = index
    break
  }
  const next = nextIndex >= 0 ? line[nextIndex] : null

  return {
    available: true,
    steps: line,
    hasPosition,
    progressMeters: progress,
    remainingMeters,
    remainingSeconds,
    etaMs: now + remainingSeconds * 1000,
    currentIndex,
    currentRoad: roadName(current),
    nextStep: next
      ? {
          index: next.index,
          step: next,
          distanceMeters: Math.max(0, next.startMeters - stepProgress),
        }
      : null,
    instruction: next ? instructionFor(next) : null,
    completed: stepsDistance > 0 && stepProgress >= stepsDistance - 1,
  }
}
