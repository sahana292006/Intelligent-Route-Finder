import { useCallback, useEffect, useRef, useState } from 'react'
import { offsetPoint, pointAlongPolyline } from '../utils/geo'

const BASE_SPEED_METRES_PER_SECOND = 8

/**
 * Simulation mode for development only.
 *
 * It moves a marker along the real Valhalla route line, so progress, turns,
 * voice prompts, arrival and rerouting can be checked without a drive. The mode
 * is always labelled, and it never pretends to be a GPS permission result: real
 * navigation keeps using the device position.
 */
export function useRouteSimulation({ geometry, enabled }) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeedState] = useState(2)
  const [progress, setProgress] = useState(0)
  const [offRoute, setOffRoute] = useState(false)
  const [position, setPosition] = useState(null)

  const frameRef = useRef(0)
  const lastRef = useRef(0)
  const progressRef = useRef(0)
  const geometryRef = useRef(geometry)

  useEffect(() => {
    geometryRef.current = geometry
  }, [geometry])

  const paint = useCallback(() => {
    const line = geometryRef.current ?? []
    if (line.length < 2) {
      setPosition(null)
      return
    }
    const point = pointAlongPolyline(line, progressRef.current)
    if (!point) {
      setPosition(null)
      return
    }
    // Off-route simulation moves the marker 120 m beside the road, so the real
    // reroute path can be tested; the point is still clearly simulated.
    const next = offRoute ? offsetPoint(point, (point.heading ?? 0) + Math.PI / 2, 120) : point
    setPosition({ lat: next.lat, lon: next.lon, accuracy: 8, speed: 8, heading: null })
  }, [offRoute])

  useEffect(() => {
    if (enabled) return undefined
    queueMicrotask(() => {
      setPlaying(false)
      setProgress(0)
      setOffRoute(false)
      setPosition(null)
    })
    progressRef.current = 0
    return undefined
  }, [enabled])

  useEffect(() => {
    if (!playing || !enabled) return undefined

    const step = (time) => {
      if (!lastRef.current) lastRef.current = time
      const delta = (time - lastRef.current) / 1000
      lastRef.current = time
      progressRef.current += delta * BASE_SPEED_METRES_PER_SECOND * speed
      setProgress(progressRef.current)
      paint()
      frameRef.current = window.requestAnimationFrame(step)
    }

    frameRef.current = window.requestAnimationFrame(step)
    return () => {
      window.cancelAnimationFrame(frameRef.current)
      lastRef.current = 0
    }
  }, [playing, enabled, speed, paint])

  useEffect(() => {
    if (!enabled || !playing) return
    paint()
  }, [offRoute, paint, enabled, playing])

  const play = useCallback(() => {
    if (!enabled) return
    setPlaying(true)
    paint()
  }, [enabled, paint])

  const pause = useCallback(() => setPlaying(false), [])

  const reset = useCallback(() => {
    progressRef.current = 0
    setProgress(0)
    setOffRoute(false)
    paint()
  }, [paint])

  const setSpeed = useCallback((value) => {
    const number = Number(value)
    if (Number.isFinite(number) && number > 0) setSpeedState(Math.min(8, number))
  }, [])

  /** Jumps to just before the next turn, to hear the warning quickly. */
  const jumpToTurn = useCallback(
    (metres) => {
      const value = Number(metres)
      if (!Number.isFinite(value)) return
      progressRef.current = Math.max(0, value - 260)
      setProgress(progressRef.current)
      paint()
    },
    [paint],
  )

  const setOffRouteMode = useCallback((value) => setOffRoute(Boolean(value)), [])

  return {
    enabled,
    playing,
    speed,
    progress,
    position,
    offRoute,
    play,
    pause,
    reset,
    setSpeed,
    jumpToTurn,
    setOffRouteMode,
  }
}
