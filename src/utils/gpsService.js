import { metresBetween } from './geo.js'

/**
 * One GPS watcher for the whole app.
 *
 * A second watcher would double every update and can leave a phone GPS running
 * after the screen closed, so this service keeps a single watch id and replaces
 * it only when a new watch is asked for. Errors are mapped to short messages the
 * screen can show directly; nothing is faked when the device gives no position.
 */

let watchId = null
let listeners = null

export const GPS_ERRORS = {
  insecure:
    'This address is not secure, so the browser will not share your location. Location works only on https:// or on localhost.',
  unsupported: 'This browser cannot share a location. You can still follow the route on the map.',
  denied:
    'Location permission was denied. Allow Location for this site in your browser settings, then try again.',
  unavailable:
    'Your device could not get a location. Switch location services on and move to an open area.',
  timeout: 'No GPS fix yet. Move to an open area — the app keeps trying.',
}

/** A readable reason, or '' when the browser can give a location. */
export function gpsBlockReason() {
  if (typeof window === 'undefined') return GPS_ERRORS.unsupported
  if (!window.isSecureContext) return GPS_ERRORS.insecure
  if (!navigator.geolocation?.watchPosition) return GPS_ERRORS.unsupported
  return ''
}

/** Reads one position once. Used to start navigation from the real fix. */
export function readPosition({ timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
      reject(new Error(GPS_ERRORS.unsupported))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (fix) => resolve(fixFromGeolocation(fix)),
      (failure) => reject(new Error(gpsMessage(failure))),
      { enableHighAccuracy: true, maximumAge: 2000, timeout },
    )
  })
}

/** Starts (or replaces) the only GPS watch. */
export function startGpsWatch({ onFix, onStatus, onError }) {
  stopGpsWatch()
  const blocked = gpsBlockReason()
  if (blocked) {
    onError?.(blocked)
    return false
  }

  listeners = { onFix, onStatus, onError }
  watchId = navigator.geolocation.watchPosition(
    (fix) => {
      if (!listeners) return
      const reading = fixFromGeolocation(fix)
      listeners.onStatus?.(reading.accuracy > 100 ? 'inaccurate' : 'tracking')
      listeners.onFix?.(reading)
    },
    (failure) => {
      if (!listeners) return
      // A timeout keeps the watch alive: Android often delivers a fix later.
      if (failure.code === 3) {
        listeners.onStatus?.('starting')
        listeners.onError?.(GPS_ERRORS.timeout)
        return
      }
      listeners.onStatus?.(failure.code === 1 ? 'denied' : 'error')
      listeners.onError?.(gpsMessage(failure))
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  )
  return true
}

export function stopGpsWatch() {
  if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
    navigator.geolocation.clearWatch(watchId)
  }
  watchId = null
  listeners = null
}

/** True while a watcher is open, so a duplicate watch can be prevented. */
export function isWatching() {
  return watchId !== null
}

/**
 * Turns a device fix into our own shape. Speed and heading are null when the
 * device did not report them, so the arrow is never rotated by a bad value
 * (Android reports null heading at walking speed).
 */
export function fixFromGeolocation(fix) {
  const coords = fix?.coords ?? {}
  const heading =
    typeof coords.heading === 'number' && Number.isFinite(coords.heading) ? coords.heading : null
  const speed =
    typeof coords.speed === 'number' && Number.isFinite(coords.speed) && coords.speed >= 0
      ? coords.speed
      : null
  return {
    lat: Number(coords.latitude?.toFixed?.(6) ?? coords.latitude),
    lon: Number(coords.longitude?.toFixed?.(6) ?? coords.longitude),
    accuracy: Math.max(0, Number(coords.accuracy) || 0),
    heading,
    speed,
    timestamp: Number(fix?.timestamp) || Date.now(),
  }
}

export function gpsMessage(failure) {
  if (failure?.code === 1) return GPS_ERRORS.denied
  if (failure?.code === 2) return GPS_ERRORS.unavailable
  if (failure?.code === 3) return GPS_ERRORS.timeout
  return GPS_ERRORS.unavailable
}

/**
 * A heading for the arrow: the reported one when it is reliable, otherwise the
 * direction of travel from the previous fix (still the real movement).
 */
export function travelHeading(current, previous) {
  if (current?.heading !== null && Number.isFinite(current?.heading)) return current.heading
  if (!current || !previous) return null
  const metres = metresBetween(previous, current)
  if (!(metres > 2)) return null
  const bearing = bearingBetween(previous, current)
  return Number.isFinite(bearing) ? bearing : null
}

/** Clockwise degrees from north. */
export function bearingBetween(from, to) {
  if (!from || !to) return null
  const toRad = (deg) => (deg * Math.PI) / 180
  const toDeg = (rad) => (rad * 180) / Math.PI
  const lat1 = toRad(from.lat)
  const lat2 = toRad(to.lat)
  const dLon = toRad(to.lon - from.lon)
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return (toDeg(Math.atan2(y, x)) + 360) % 360
}
