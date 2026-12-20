import { useCallback, useEffect, useRef, useState } from 'react'
import { distanceAlongPolyline, pointAlongPolyline, polylineLength } from '../utils/geo'

const MIN_DURATION_SECONDS = 14
const MAX_DURATION_SECONDS = 48
const UI_FRAME_MS = 33
const NOTICE_MS = 3600

/**
 * Demo mode: moves a clearly labelled simulated delivery bike along the real
 * planned road geometry at a smooth, scaled speed. It uses no GPS and never
 * replaces real journey tracking. Reaching each stop is based on the stop's
 * own position along the route line.
 */
export function useDemoJourney({ geometry, stops }) {
  const [status, setStatus] = useState('idle')
  const [position, setPosition] = useState(null)
  const [distance, setDistance] = useState(0)
  const [total, setTotal] = useState(0)
  const [completed, setCompleted] = useState(0)
  const [notification, setNotification] = useState(null)

  const geometryRef = useRef(geometry)
  const stopsRef = useRef(stops)
  const statusRef = useRef('idle')
  const distanceRef = useRef(0)
  const totalRef = useRef(0)
  const speedRef = useRef(1)
  const completedRef = useRef(0)
  const stopDistancesRef = useRef([])
  const headingRef = useRef(0)
  const noticeTimer = useRef(null)
  const noticeId = useRef(0)

  useEffect(() => {
    stopsRef.current = stops
  }, [stops])

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current)
      noticeTimer.current = null
    }
  }, [])

  const notify = useCallback(
    (text, sticky = false) => {
      clearNoticeTimer()
      noticeId.current += 1
      const id = noticeId.current
      setNotification({ id, text })
      if (!sticky) {
        noticeTimer.current = window.setTimeout(() => {
          setNotification((current) => (current?.id === id ? null : current))
          noticeTimer.current = null
        }, NOTICE_MS)
      }
    },
    [clearNoticeTimer],
  )

  const stopDemo = useCallback(() => {
    clearNoticeTimer()
    noticeId.current += 1
    statusRef.current = 'idle'
    setStatus('idle')
    distanceRef.current = 0
    totalRef.current = 0
    completedRef.current = 0
    stopDistancesRef.current = []
    headingRef.current = 0
    setDistance(0)
    setTotal(0)
    setCompleted(0)
    setPosition(null)
    setNotification(null)
  }, [clearNoticeTimer])

  const startDemo = useCallback(() => {
    const line = geometryRef.current ?? []
    const list = stopsRef.current ?? []
    if (line.length < 2 || list.length === 0) return

    const length = polylineLength(line)
    if (!(length > 0)) return

    clearNoticeTimer()
    noticeId.current += 1

    // Where each destination sits along the road line, kept in visit order.
    let previous = 0
    const stopDistances = list.map((stop) => {
      const along = distanceAlongPolyline(stop, line)
      const value = Math.min(length, Math.max(previous, Number.isFinite(along) ? along : previous))
      previous = value
      return value
    })
    stopDistancesRef.current = stopDistances
    totalRef.current = length

    // Demo speed is scaled so a typical route completes in a short preview.
    const durationSeconds = Math.min(
      MAX_DURATION_SECONDS,
      Math.max(MIN_DURATION_SECONDS, length / 14),
    )
    speedRef.current = length / durationSeconds
    distanceRef.current = 0
    completedRef.current = 0

    const startPoint = pointAlongPolyline(line, 0)
    headingRef.current = startPoint?.heading ?? 0
    setTotal(length)
    setDistance(0)
    setCompleted(0)
    setNotification(null)
    setPosition(
      startPoint
        ? { lat: startPoint.lat, lon: startPoint.lon, heading: startPoint.heading }
        : null,
    )
    statusRef.current = 'running'
    setStatus('running')
  }, [clearNoticeTimer])

  const pauseDemo = useCallback(() => {
    if (statusRef.current !== 'running') return
    statusRef.current = 'paused'
    setStatus('paused')
  }, [])

  const resumeDemo = useCallback(() => {
    if (statusRef.current !== 'paused') return
    statusRef.current = 'running'
    setStatus('running')
  }, [])

  useEffect(() => {
    const previous = geometryRef.current
    geometryRef.current = geometry
    if (previous !== geometry) stopDemo()
  }, [geometry, stopDemo])

  useEffect(
    () => () => {
      clearNoticeTimer()
      statusRef.current = 'idle'
    },
    [clearNoticeTimer],
  )

  // Movement loop. It stops when paused, stopped, finished or unmounted.
  useEffect(() => {
    if (status !== 'running') return undefined

    let raf = 0
    let lastTime = performance.now()
    let lastUi = 0

    const step = (now) => {
      if (statusRef.current !== 'running') return
      const line = geometryRef.current ?? []
      const length = totalRef.current
      const dt = Math.min(0.12, Math.max(0, (now - lastTime) / 1000))
      lastTime = now

      const next = Math.min(length, distanceRef.current + speedRef.current * dt)
      const point = pointAlongPolyline(line, next)
      if (!point) return

      // Smooth the heading so the bike turns gently at road corners.
      let heading = headingRef.current
      let turn = point.heading - heading
      turn = Math.atan2(Math.sin(turn), Math.cos(turn))
      heading += turn * Math.min(1, dt * 9)

      let completedNow = completedRef.current
      let reached = 0
      const stopDistances = stopDistancesRef.current
      while (completedNow < stopDistances.length && next >= stopDistances[completedNow]) {
        completedNow += 1
        reached += 1
      }

      const allReached = completedNow >= stopDistances.length
      const atEnd = next >= length
      if (allReached || atEnd) {
        const endPoint = pointAlongPolyline(line, length) ?? point
        const endHeading = endPoint.heading ?? heading
        distanceRef.current = length
        completedRef.current = stopDistances.length
        headingRef.current = endHeading
        setDistance(length)
        setCompleted(stopDistances.length)
        setPosition({ lat: endPoint.lat, lon: endPoint.lon, heading: endHeading })
        statusRef.current = 'finished'
        setStatus('finished')
        notify('All destinations reached! Journey completed.', true)
        return
      }

      distanceRef.current = next
      headingRef.current = heading

      if (reached > 0) {
        completedRef.current = completedNow
        setCompleted(completedNow)
        notify(`Destination ${completedNow} Reached!`)
      }

      if (now - lastUi >= UI_FRAME_MS || reached > 0) {
        lastUi = now
        setDistance(next)
        setPosition({ lat: point.lat, lon: point.lon, heading })
      }

      raf = window.requestAnimationFrame(step)
    }

    raf = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(raf)
  }, [status, notify])

  return {
    status,
    position,
    distance,
    total,
    completed,
    totalStops: stops?.length ?? 0,
    notification,
    active: status !== 'idle',
    startDemo,
    pauseDemo,
    resumeDemo,
    stopDemo,
  }
}
