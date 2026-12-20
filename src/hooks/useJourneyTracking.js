import { useCallback, useEffect, useRef, useState } from 'react'
import {
  distanceToPolyline,
  offsetPoint,
  pointAlongPolyline,
  polylineLength,
} from '../utils/geo'

const REQUIRED_SAMPLES = 3
const COOLDOWN_MS = 20000
const MAX_SLACK_METRES = 60
const DEMO_STEP_METRES = 15

/**
 * Watches the driver's GPS while a journey is active.
 *
 * A deviation is reported only when the fix is clearly outside the plan:
 * the GPS accuracy is subtracted from the measured distance, and several
 * samples in a row must agree. A cooldown stops repeated recalculation.
 *
 * Demo mode moves a clearly labelled simulated dot along the real route line.
 * It never claims to be real GPS.
 */
export function useJourneyTracking({ active, demo, geometry, threshold, onDeviation }) {
  const [rawStatus, setRawStatus] = useState('idle')
  const [position, setPosition] = useState(null)
  const [accuracy, setAccuracy] = useState(0)
  const [deviation, setDeviation] = useState(null)
  const [error, setError] = useState('')

  const geometryRef = useRef(geometry)
  const thresholdRef = useRef(threshold)
  const deviationRef = useRef(onDeviation)
  const samplesRef = useRef(0)
  const cooldownRef = useRef(0)
  const demoRef = useRef({ distance: 0, offset: 0 })

  useEffect(() => {
    geometryRef.current = geometry
  }, [geometry])

  useEffect(() => {
    thresholdRef.current = threshold
  }, [threshold])

  useEffect(() => {
    deviationRef.current = onDeviation
  }, [onDeviation])

  const evaluate = useCallback((point, accuracyMetres) => {
    const line = geometryRef.current ?? []
    const metres = distanceToPolyline(point, line)
    const fixAccuracy = Number.isFinite(accuracyMetres) ? Math.max(0, accuracyMetres) : 0

    setPosition(point)
    setAccuracy(fixAccuracy)
    setDeviation(Number.isFinite(metres) ? metres : null)

    if (!Number.isFinite(metres)) return

    const now = Date.now()
    if (now < cooldownRef.current) return

    // A poor fix can be 40 m wrong, so it must not count as a deviation on its own.
    const slack = Math.min(Math.max(fixAccuracy, 5), MAX_SLACK_METRES)
    const offRoute = metres - slack > (thresholdRef.current ?? 80)

    samplesRef.current = offRoute ? samplesRef.current + 1 : 0
    if (samplesRef.current >= REQUIRED_SAMPLES) {
      samplesRef.current = 0
      cooldownRef.current = now + COOLDOWN_MS
      deviationRef.current?.(point, metres)
    }
  }, [])

  /* ---------------- real GPS ---------------- */

  useEffect(() => {
    if (!active || demo) return undefined

    if (!navigator.geolocation?.watchPosition) return undefined

    let cancelled = false
    samplesRef.current = 0

    try {
      navigator.permissions
        ?.query?.({ name: 'geolocation' })
        .then((permission) => {
          if (cancelled) return
          if (permission.state === 'denied') {
            setRawStatus('denied')
            setError(
              'Location permission is blocked for this site. Allow Location in your browser settings, then start the journey again.',
            )
          }
        })
        .catch(() => {})
    } catch {
      // Some browsers cannot report permission state; the watch still asks.
    }

    const watcher = navigator.geolocation.watchPosition(
      (fix) => {
        if (cancelled) return
        setRawStatus('tracking')
        setError('')
        evaluate(
          {
            lat: Number(fix.coords.latitude.toFixed(6)),
            lon: Number(fix.coords.longitude.toFixed(6)),
          },
          fix.coords.accuracy || 0,
        )
      },
      (failure) => {
        if (cancelled) return
        setRawStatus(failure.code === 1 ? 'denied' : 'error')
        setError(
          failure.code === 1
            ? 'Location permission was denied. Allow Location for this site.'
            : failure.code === 2
              ? 'Your device could not get a location. Switch location services on.'
              : 'Getting your location took too long. Try again.',
        )
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    )

    return () => {
      cancelled = true
      if (watcher !== undefined) navigator.geolocation.clearWatch(watcher)
      setPosition(null)
      setDeviation(null)
      setRawStatus('idle')
      setError('')
    }
  }, [active, demo, evaluate])

  /* ---------------- demo movement ---------------- */

  const emitDemo = useCallback(() => {
    const line = geometryRef.current ?? []
    const base = pointAlongPolyline(line, demoRef.current.distance)
    if (!base) return
    const point = offsetPoint(base, base.heading + Math.PI / 2, demoRef.current.offset)
    evaluate(point, 0)
  }, [evaluate])

  const advance = useCallback(
    (metres) => {
      const total = polylineLength(geometryRef.current ?? [])
      demoRef.current.distance = Math.min(total, demoRef.current.distance + metres)
      emitDemo()
    },
    [emitDemo],
  )

  useEffect(() => {
    if (!active || !demo) return undefined

    const line = geometryRef.current ?? []
    if (line.length < 2) return undefined

    demoRef.current = { distance: 0, offset: 0 }
    samplesRef.current = 0
    cooldownRef.current = 0

    // Deferred one tick so the first simulated fix is not a render inside the effect.
    const first = window.setTimeout(emitDemo, 0)
    const timer = window.setInterval(() => advance(DEMO_STEP_METRES), 1400)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [active, demo, advance, emitDemo])

  const step = useCallback(() => advance(100), [advance])

  const leaveRoute = useCallback(() => {
    demoRef.current.offset += 220
    emitDemo()
  }, [emitDemo])

  const backToRoute = useCallback(() => {
    demoRef.current.offset = 0
    emitDemo()
  }, [emitDemo])

  const supported =
    typeof navigator !== 'undefined' && Boolean(navigator.geolocation?.watchPosition)
  const simulated = Boolean(active && demo)
  const noDemoLine = Boolean(active && demo && (geometry?.length ?? 0) < 2)
  const status = !active
    ? 'idle'
    : demo
      ? 'simulated'
      : supported
        ? rawStatus === 'idle'
          ? 'starting'
          : rawStatus
        : 'unsupported'
  const message = supported
    ? noDemoLine
      ? 'There is no route line to simulate along.'
      : error
    : 'This browser cannot share a location. Please type the starting location.'

  return {
    status,
    position,
    accuracy,
    deviation,
    error: message,
    simulated,
    step,
    leaveRoute,
    backToRoute,
  }
}
