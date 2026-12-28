import { useCallback, useEffect, useRef, useState } from 'react'
import { distanceToPolyline, secureContextProblem } from '../utils/geo'

const REQUIRED_SAMPLES = 3
const COOLDOWN_MS = 20000
const WEAK_ACCURACY_METRES = 100

/**
 * Watches the device GPS while a journey is active.
 *
 * Only real device positions are used. A poor fix is shown with its accuracy
 * and never claims a precision the device did not report. A deviation is
 * reported only when the fix is clearly outside the plan: the GPS accuracy is
 * subtracted from the measured distance, and several samples in a row must
 * agree. A cooldown stops repeated recalculation.
 */
export function useJourneyTracking({ active, geometry, threshold, onDeviation }) {
  const [rawStatus, setRawStatus] = useState('idle')
  const [position, setPosition] = useState(null)
  const [accuracy, setAccuracy] = useState(0)
  const [heading, setHeading] = useState(null)
  const [deviation, setDeviation] = useState(null)
  const [error, setError] = useState('')

  const geometryRef = useRef(geometry)
  const thresholdRef = useRef(threshold)
  const deviationRef = useRef(onDeviation)
  const samplesRef = useRef(0)
  const cooldownRef = useRef(0)

  useEffect(() => {
    geometryRef.current = geometry
  }, [geometry])

  useEffect(() => {
    thresholdRef.current = threshold
  }, [threshold])

  useEffect(() => {
    deviationRef.current = onDeviation
  }, [onDeviation])

  const evaluate = useCallback((point, accuracyMetres, headingDegrees = null) => {
    const line = geometryRef.current ?? []
    const metres = distanceToPolyline(point, line)
    const fixAccuracy = Number.isFinite(accuracyMetres) ? Math.max(0, accuracyMetres) : 0

    setPosition(point)
    setAccuracy(fixAccuracy)
    setHeading(
      headingDegrees !== null && Number.isFinite(Number(headingDegrees))
        ? Number(headingDegrees)
        : null,
    )
    setDeviation(Number.isFinite(metres) ? metres : null)

    if (!Number.isFinite(metres)) return

    const now = Date.now()
    if (now < cooldownRef.current) return

    // A weak fix can be hundreds of metres wrong, so it never triggers a route
    // recalculation. Otherwise the full reported accuracy is subtracted from
    // the measured distance before a fix counts as off route.
    if (!(fixAccuracy > 0) || fixAccuracy > WEAK_ACCURACY_METRES) {
      samplesRef.current = 0
      return
    }
    const offRoute = metres - Math.max(fixAccuracy, 5) > (thresholdRef.current ?? 80)

    samplesRef.current = offRoute ? samplesRef.current + 1 : 0
    if (samplesRef.current >= REQUIRED_SAMPLES) {
      samplesRef.current = 0
      cooldownRef.current = now + COOLDOWN_MS
      deviationRef.current?.(point, metres)
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined

    // An insecure address (plain http:// on the home Wi-Fi) makes every
    // location call fail, so no watch is started; the reason is shown instead.
    if (secureContextProblem()) return undefined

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
        const fixAccuracy = Math.max(0, Number(fix.coords.accuracy) || 0)
        // A weak fix is still used, but it is labelled as weak so the screen
        // never claims better accuracy than the device reported.
        setRawStatus(fixAccuracy > WEAK_ACCURACY_METRES ? 'inaccurate' : 'tracking')
        setError('')
        const rawHeading = fix.coords.heading
        const fixHeading =
          typeof rawHeading === 'number' && Number.isFinite(rawHeading) ? rawHeading : null
        evaluate(
          {
            lat: Number(fix.coords.latitude.toFixed(6)),
            lon: Number(fix.coords.longitude.toFixed(6)),
          },
          fixAccuracy,
          fixHeading,
        )
      },
      (failure) => {
        if (cancelled) return
        // A timeout does not stop the watch: Android Chrome keeps looking and a
        // fix can still arrive. It only becomes a hard error before the first fix.
        if (failure.code === 3) {
          setRawStatus((current) =>
            current === 'tracking' || current === 'inaccurate' ? current : 'starting',
          )
          setError('No GPS fix yet. Move to an open area — the app keeps trying.')
          return
        }
        setRawStatus(failure.code === 1 ? 'denied' : 'error')
        setError(
          failure.code === 1
            ? 'Location permission was denied. Allow Location for this site in your browser settings.'
            : 'Your device could not get a location. Switch location services on.',
        )
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    )

    return () => {
      cancelled = true
      if (watcher !== undefined) navigator.geolocation.clearWatch(watcher)
      setPosition(null)
      setAccuracy(0)
      setHeading(null)
      setDeviation(null)
      setRawStatus('idle')
      setError('')
    }
  }, [active, evaluate])

  const insecure = secureContextProblem()
  const supported =
    typeof navigator !== 'undefined' && Boolean(navigator.geolocation?.watchPosition)
  const status = !active
    ? 'idle'
    : insecure
      ? 'insecure'
      : supported
        ? rawStatus === 'idle'
          ? 'starting'
          : rawStatus
        : 'unsupported'
  const message = insecure
    ? insecure
    : supported
      ? error
      : 'This browser cannot share a location. You can still use the route and confirm deliveries manually.'

  return {
    status,
    position,
    accuracy,
    heading,
    deviation,
    error: message,
  }
}
