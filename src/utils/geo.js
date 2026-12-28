/** Small geodesy helpers. No map service is called for any of these. */

/**
 * Browsers share the device location only on a secure address (https://) or on
 * localhost. A phone that opens http://192.168.x.x:5173 gets no GPS at all, so
 * the app says why instead of showing a misleading "permission denied".
 */
export const LOCATION_NEEDS_HTTPS =
  'This address is not secure, so the browser will not share your location. Location works only on https:// or on localhost. Start the app with "npm run dev:phone" and open the https:// address shown on this computer.'

export function secureContextProblem() {
  if (typeof window === 'undefined') return ''
  if (window.isSecureContext) return ''
  return LOCATION_NEEDS_HTTPS
}

const EARTH_RADIUS = 6371008.8
const toRad = (degrees) => (degrees * Math.PI) / 180
const toDeg = (radians) => (radians * 180) / Math.PI

/** Great-circle distance in metres between two {lat, lon} points. */
export function metresBetween(a, b) {
  if (!a || !b) return Infinity
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Local metres of `point` relative to `origin` (good enough at city scale). */
function toMetres(point, origin) {
  const x = toRad(point.lon - origin.lon) * Math.cos(toRad(origin.lat)) * EARTH_RADIUS
  const y = toRad(point.lat - origin.lat) * EARTH_RADIUS
  return [x, y]
}

/**
 * Shortest distance in metres from a point to a route line.
 * Uses point-to-segment distance, so a point beside a long straight road is
 * measured against the road itself, not only against its corners.
 */
export function distanceToPolyline(point, line) {
  if (!point || !Array.isArray(line) || line.length === 0) return Infinity
  if (line.length === 1) return metresBetween(point, line[0])

  let best = Infinity
  for (let index = 0; index < line.length - 1; index += 1) {
    const [ax, ay] = toMetres(line[index], point)
    const [bx, by] = toMetres(line[index + 1], point)
    const dx = bx - ax
    const dy = by - ay
    const lengthSq = dx * dx + dy * dy
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lengthSq))
    const distance = Math.hypot(ax + t * dx, ay + t * dy)
    if (distance < best) best = distance
  }
  return best
}

/** Total length of a route line in metres. */
export function polylineLength(line) {
  if (!Array.isArray(line) || line.length < 2) return 0
  let total = 0
  for (let index = 0; index < line.length - 1; index += 1) {
    total += metresBetween(line[index], line[index + 1])
  }
  return total
}

/**
 * The point `metres` along a route line, with its local heading in radians.
 * Used only by demo mode, so it moves along the real planned geometry.
 */
export function pointAlongPolyline(line, metres) {
  if (!Array.isArray(line) || line.length === 0) return null
  if (line.length === 1) return { ...line[0], heading: 0 }

  let remaining = Math.max(0, metres)
  for (let index = 0; index < line.length - 1; index += 1) {
    const from = line[index]
    const to = line[index + 1]
    const segment = metresBetween(from, to)
    if (segment >= remaining && segment > 0) {
      const ratio = remaining / segment
      const [dx, dy] = toMetres(to, from)
      return {
        lat: from.lat + (to.lat - from.lat) * ratio,
        lon: from.lon + (to.lon - from.lon) * ratio,
        heading: Math.atan2(dx, dy),
      }
    }
    remaining -= segment
  }

  const last = line[line.length - 1]
  const before = line[line.length - 2]
  const [dx, dy] = toMetres(last, before)
  return { ...last, heading: Math.atan2(dx, dy) }
}

/**
 * Distance in metres along a route line to the point nearest `point`.
 * Demo mode uses this to know exactly when the vehicle reaches each stop.
 */
export function distanceAlongPolyline(point, line) {
  if (!point || !Array.isArray(line) || line.length === 0) return Infinity
  if (line.length === 1) return 0

  let travelled = 0
  let best = Infinity
  let bestAlong = 0
  for (let index = 0; index < line.length - 1; index += 1) {
    const from = line[index]
    const to = line[index + 1]
    const segment = metresBetween(from, to)
    const [ax, ay] = toMetres(from, point)
    const [bx, by] = toMetres(to, point)
    const dx = bx - ax
    const dy = by - ay
    const lengthSq = dx * dx + dy * dy
    // Project `point` (the origin of this local frame) onto the segment.
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lengthSq))
    const distance = Math.hypot(ax + t * dx, ay + t * dy)
    if (distance < best) {
      best = distance
      bestAlong = travelled + segment * t
    }
    travelled += segment
  }
  return bestAlong
}

/**
 * Closest point on a route line to `point`, for choosing a road stretch on the
 * map. Returns the snapped coordinate and its distance in metres.
 */
export function snapToPolyline(point, line) {
  if (!point || !Array.isArray(line) || line.length === 0) return null
  if (line.length === 1) {
    return { lat: line[0].lat, lon: line[0].lon, distance: metresBetween(point, line[0]) }
  }

  let best = null
  for (let index = 0; index < line.length - 1; index += 1) {
    const from = line[index]
    const to = line[index + 1]
    const [ax, ay] = toMetres(from, point)
    const [bx, by] = toMetres(to, point)
    const dx = bx - ax
    const dy = by - ay
    const lengthSq = dx * dx + dy * dy
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lengthSq))
    const x = ax + t * dx
    const y = ay + t * dy
    const distance = Math.hypot(x, y)
    if (!best || distance < best.distance) {
      best = {
        lat: from.lat + (to.lat - from.lat) * t,
        lon: from.lon + (to.lon - from.lon) * t,
        distance,
      }
    }
  }
  return best ? { lat: best.lat, lon: best.lon, distance: best.distance } : null
}

/** Moves a point `metres` along `heading` (radians, clockwise from north). */
export function offsetPoint(point, heading, metres) {
  if (!point || !Number.isFinite(metres)) return point
  const dLat = (Math.cos(heading) * metres) / EARTH_RADIUS
  const dLon =
    (Math.sin(heading) * metres) / (EARTH_RADIUS * Math.cos(toRad(point.lat)) || 1)
  return {
    lat: point.lat + toDeg(dLat),
    lon: point.lon + toDeg(dLon),
  }
}
