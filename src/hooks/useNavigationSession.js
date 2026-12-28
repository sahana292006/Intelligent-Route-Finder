import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { navigationRerouteRequest, navigationRouteRequest } from '../api/navigation'
import { ApiError } from '../api/client'
import { distanceToPolyline, metresBetween } from '../utils/geo'
import { createOffRouteDetector } from '../utils/offRoute'
import { NavigationVoice, isVoiceSupported } from '../utils/navigationVoice'
import {
  announceDistances,
  buildValhallaNavigationState,
  instructionText,
  isGuidanceManeuver,
  voiceLine,
} from '../utils/valhallaNavigation'

/** Navigation states. Only the moves this hook allows can happen. */
export const NAV_STATE = {
  IDLE: 'IDLE',
  REQUESTING_LOCATION: 'REQUESTING_LOCATION',
  LOADING_ROUTE: 'LOADING_ROUTE',
  READY: 'READY',
  NAVIGATING: 'NAVIGATING',
  REROUTING: 'REROUTING',
  ARRIVED_AT_STOP: 'ARRIVED_AT_STOP',
  COMPLETED: 'COMPLETED',
  ERROR: 'ERROR',
}

const ARRIVAL_RADIUS_METRES = 60
const LEAVE_RADIUS_METRES = 120

function stopPayload(stop) {
  return {
    id: stop?.key ?? null,
    name: stop?.name ?? stop?.label ?? null,
    lat: stop.lat,
    lon: stop.lon,
  }
}

/**
 * The GPS-driven navigation engine for one live journey.
 *
 * It owns four things: the Valhalla route, the maneuver progress, the voice
 * announcements and automatic rerouting. The device position is passed in from
 * the tracking hook, so the app still has exactly one GPS watcher.
 *
 * Nothing is guessed: when Valhalla fails, the last route stays on the map and
 * the screen says the route could not be updated.
 */
export function useNavigationSession({
  active,
  token,
  mode,
  position,
  accuracy = 0,
  stops = [],
  deliveredCount = 0,
}) {
  const [state, setState] = useState(NAV_STATE.IDLE)
  const [route, setRoute] = useState(null)
  const [nav, setNav] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [rerouteFailed, setRerouteFailed] = useState(false)
  const [distanceToStop, setDistanceToStop] = useState(null)
  const [muted, setMuted] = useState(false)
  const voiceSupported = useMemo(() => isVoiceSupported(), [])

  const detectorRef = useRef(createOffRouteDetector())
  const announcedRef = useRef(new Set())
  const versionRef = useRef(0)
  const routeRef = useRef(null)
  const positionRef = useRef(null)
  const stopsRef = useRef(stops)
  const deliveredRef = useRef(deliveredCount)
  const stateRef = useRef(NAV_STATE.IDLE)
  const fetchingRef = useRef(false)
  const abortRef = useRef(null)
  const startedRef = useRef(false)
  const deliveredSeenRef = useRef(0)
  const arrivalAnnouncedRef = useRef(-1)

  const [voice] = useState(() => new NavigationVoice())

  const openStops = useMemo(
    () => stops.slice(Math.min(deliveredCount, stops.length)),
    [stops, deliveredCount],
  )
  const openStopsRef = useRef(openStops)

  // Refs are updated in effects, never during render (react-hooks/refs).
  useEffect(() => {
    stopsRef.current = stops
    deliveredRef.current = deliveredCount
    positionRef.current = position
    routeRef.current = route
    stateRef.current = state
    openStopsRef.current = openStops
  })

  const speak = useCallback(
    (text) => {
      if (!text) return false
      return voice.speak(text)
    },
    [voice],
  )

  /** Called from the Start button, because speech needs a real user action. */
  const prepare = useCallback(() => {
    if (!voiceSupported) return false
    const ready = voice.initialize()
    setMuted(voice.muted)
    return ready
  }, [voice, voiceSupported])

  const applyRoute = useCallback(
    (next, { announceStart = false } = {}) => {
      versionRef.current += 1
      announcedRef.current.clear()
      detectorRef.current.reset()
      setRoute(next)
      routeRef.current = next
      const navState = buildValhallaNavigationState({
        route: next,
        position: positionRef.current,
      })
      setNav(navState)
      if (announceStart) {
        const first = (next.maneuvers ?? []).find(isGuidanceManeuver)
        speak(
          first
            ? `Navigation started. ${instructionText(first)}`
            : 'Navigation started. Follow the route on the map.',
        )
      }
    },
    [speak],
  )

  /** Loads the first navigation route from the current position. */
  const load = useCallback(async () => {
    const point = positionRef.current
    if (!point || fetchingRef.current) return
    const open = openStopsRef.current
    if (open.length === 0) {
      setState(NAV_STATE.COMPLETED)
      return
    }

    fetchingRef.current = true
    setState(NAV_STATE.LOADING_ROUTE)
    setError('')
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const response = await navigationRouteRequest(token, {
        start: { lat: point.lat, lon: point.lon },
        stops: open.map(stopPayload),
        mode,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      applyRoute(response, { announceStart: true })
      setState(NAV_STATE.NAVIGATING)
      startedRef.current = true
      deliveredSeenRef.current = deliveredRef.current
      setNotice('')
      setRerouteFailed(false)
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setState(NAV_STATE.ERROR)
      setError(
        failure instanceof ApiError
          ? failure.message
          : 'The navigation route could not be loaded. Check your connection and try again.',
      )
    } finally {
      fetchingRef.current = false
    }
  }, [applyRoute, mode, token])

  /** Replaces the route from the driver's position, through the open stops only. */
  const reroute = useCallback(
    async ({ announce = false } = {}) => {
      const point = positionRef.current
      const open = openStopsRef.current
      if (!point || open.length === 0) return false
      if (fetchingRef.current) return false

      fetchingRef.current = true
      setState(NAV_STATE.REROUTING)
      setError('')
      if (announce) speak('You are off route. Rerouting.')
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      try {
        const response = await navigationRerouteRequest(token, {
          start: { lat: point.lat, lon: point.lon },
          stops: open.map(stopPayload),
          mode,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return false
        applyRoute(response)
        announcedRef.current.clear()
        arrivalAnnouncedRef.current = -1
        setRerouteFailed(false)
        setNotice('Route updated from your current position.')
        setState(NAV_STATE.NAVIGATING)
        return true
      } catch (failure) {
        if (failure?.name === 'AbortError') return false
        // The old route stays on screen: a failed reroute must not blank the map.
        setRerouteFailed(true)
        setError(
          failure instanceof ApiError
            ? failure.message
            : 'The route could not be updated. The last route is still shown.',
        )
        setState(NAV_STATE.NAVIGATING)
        return false
      } finally {
        fetchingRef.current = false
      }
    },
    [applyRoute, mode, speak, token],
  )

  /* ---- state machine ---- */

  useEffect(() => {
    if (active) return undefined
    // End of navigation: clear everything this hook owns.
    abortRef.current?.abort()
    fetchingRef.current = false
    startedRef.current = false
    queueMicrotask(() => {
      setState(NAV_STATE.IDLE)
      setRoute(null)
      setNav(null)
      setError('')
      setNotice('')
      setRerouteFailed(false)
      setDistanceToStop(null)
    })
    routeRef.current = null
    announcedRef.current.clear()
    detectorRef.current.reset()
    arrivalAnnouncedRef.current = -1
    voice.stop()
    return undefined
  }, [active, voice])

  useEffect(() => {
    if (!active) return undefined
    if (!position) {
      if (!routeRef.current) {
        queueMicrotask(() => setState(NAV_STATE.REQUESTING_LOCATION))
      }
      return undefined
    }
    if (startedRef.current || routeRef.current) return undefined
    load()
    return undefined
    // The first fix starts navigation; later fixes must not reload the route.
  }, [active, position?.lat, position?.lon, load, position])

  // A delivered stop changes the destination, so the route is rebuilt through
  // the stops that are still open. The order is never re-optimized here.
  useEffect(() => {
    if (!active) return undefined
    if (deliveredCount >= stops.length && stops.length > 0) {
      queueMicrotask(() => setState(NAV_STATE.COMPLETED))
      speak('All deliveries completed. Journey finished.')
      return undefined
    }
    if (!active) return undefined
    if (deliveredCount === deliveredSeenRef.current) return undefined
    deliveredSeenRef.current = deliveredCount
    if (!routeRef.current) return undefined
    if (deliveredCount === 0) return undefined
    reroute()
    return undefined
  }, [active, deliveredCount, stops.length, reroute, speak])

  // Progress, off-route checks, arrival and voice, driven by the real fix.
  useEffect(() => {
    if (!active || !position || !routeRef.current) return undefined
    const current = routeRef.current
    const navState = buildValhallaNavigationState({ route: current, position })
    setNav(navState)
    if (!navState) return undefined

    const live = stateRef.current
    if (live !== NAV_STATE.NAVIGATING && live !== NAV_STATE.ARRIVED_AT_STOP) return undefined

    // Off route: a repeated, accurate deviation replaces the route.
    const metres = distanceToPolyline(position, current.geometry)
    const verdict = detectorRef.current.addFix({
      point: position,
      accuracy,
      distanceToRoute: metres,
      metresBetween,
    })
    if (verdict.reroute && !fetchingRef.current) {
      reroute({ announce: true })
    }

    const stop = openStopsRef.current[0]
    if (stop) {
      const toStop = metresBetween(position, stop)
      setDistanceToStop(Number.isFinite(toStop) ? toStop : null)
      if (toStop <= ARRIVAL_RADIUS_METRES) {
        if (live !== NAV_STATE.ARRIVED_AT_STOP) {
          setState(NAV_STATE.ARRIVED_AT_STOP)
        }
        const stopNumber = deliveredRef.current + 1
        if (arrivalAnnouncedRef.current !== stopNumber) {
          arrivalAnnouncedRef.current = stopNumber
          speak(`You are arriving at delivery stop ${stopNumber}.`)
        }
        return undefined
      }
      if (toStop > LEAVE_RADIUS_METRES && live === NAV_STATE.ARRIVED_AT_STOP) {
        setState(NAV_STATE.NAVIGATING)
      }
    }

    // Voice: one early warning and one final warning per maneuver, never twice.
    const upcoming = navState.nextManeuver
    if (!upcoming) return undefined
    const { early, final } = announceDistances(position.speed ?? 0)
    const key = `${versionRef.current}:${upcoming.index}`
    const spoken = announcedRef.current
    const distance = upcoming.distanceMeters
    if (distance > early) return undefined

    const line =
      distance <= final
        ? voiceLine(upcoming.maneuver, distance, 'final')
        : voiceLine(upcoming.maneuver, distance, 'early')
    if (!line) return undefined
    if (distance <= final) {
      if (spoken.has(`${key}:final`)) return undefined
      if (speak(line)) {
        spoken.add(`${key}:final`)
        spoken.add(`${key}:early`)
      }
      return undefined
    }

    if (spoken.has(`${key}:early`)) return undefined
    if (speak(line)) spoken.add(`${key}:early`)
    return undefined
  }, [active, position, accuracy, reroute, speak])

  useEffect(
    () => () => {
      abortRef.current?.abort()
      voice.destroy()
    },
    [voice],
  )

  const toggleVoice = useCallback(() => {
    const on = voice.muted
    voice.setMuted(!on)
    setMuted(!on)
    if (on) voice.initialize()
    return on
  }, [voice])

  const testVoice = useCallback(() => {
    voice.initialize()
    return voice.test()
  }, [voice])

  const repeatInstruction = useCallback(() => voice.repeatLastInstruction(), [voice])

  const retry = useCallback(() => {
    setError('')
    setRerouteFailed(false)
    if (!routeRef.current) {
      load()
      return
    }
    reroute()
  }, [load, reroute])

  return {
    state,
    route,
    nav,
    error,
    notice,
    rerouteFailed,
    distanceToStop,
    muted,
    voiceSupported,
    prepare,
    toggleVoice,
    testVoice,
    repeatInstruction,
    retry,
    reroute,
  }
}
