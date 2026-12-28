import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import AppShell from '../components/layout/AppShell'
import RouteMap from '../components/planner/RouteMap'
import JourneyPanel from '../components/planner/JourneyPanel'
import NavigationHud from '../components/planner/NavigationHud'
import TrafficAlertsPanel from '../components/planner/TrafficAlertsPanel'
import RouteComparison from '../components/planner/RouteComparison'
import { useJourneyTracking } from '../hooks/useJourneyTracking'
import { useNavigationSession } from '../hooks/useNavigationSession'
import { useRouteSimulation } from '../hooks/useRouteSimulation'
import { headingAlongRoute } from '../utils/navigation'
import {
  BackIcon,
  CheckIcon,
  CrosshairIcon,
  ClockIcon,
  CollapseIcon,
  ExpandIcon,
  FlagIcon,
  FuelIcon,
  RoadIcon,
  UserIcon,
} from '../components/icons'
import { ApiError } from '../api/client'
import {
  applyConditionsRequest,
  journeyReplanRequest,
  liveTrafficRequest,
  routeRequest,
} from '../api/geo'
import { createJourneyRequest, updateJourneyRequest } from '../api/journeys'
import { useAuth } from '../context/AuthContext'
import { readRoutePlan, saveRoutePlan } from '../utils/routePlan'
import { estimateEnergy, formatMoney, isMotorised, modeDetails, normaliseVehicle } from '../utils/vehicle'
import './RouteMapPage.css'

const DELIVERY_LABELS = {
  10: '10 minutes',
  15: '15 minutes',
  20: '20 minutes',
  30: '30 minutes',
  45: '45 minutes',
  60: '1 hour',
}
const DEFAULT_DELIVERY_MINUTES = 10
const DEVIATION_METRES = 80
const ROUTE_VIEWS = [
  { key: 'both', label: 'Show both routes' },
  { key: 'original', label: 'Original route' },
  { key: 'optimized', label: 'Optimized route' },
]

/** Delivery duration in minutes, with a safe fallback for older saved plans. */
function stopDeliveryMinutes(stop) {
  const minutes = Number(stop?.deliveryMinutes)
  return minutes > 0 ? minutes : DEFAULT_DELIVERY_MINUTES
}

function deliveryLabel(stop) {
  const minutes = stopDeliveryMinutes(stop)
  return DELIVERY_LABELS[minutes] ?? `${minutes} minutes`
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  const kilometres = meters / 1000
  return `${kilometres.toFixed(kilometres < 10 ? 1 : 0)} km`
}

/** The entered name when we have it, else the first two parts of the OSM label. */
function displayName(point) {
  if (point?.name) return point.name
  const parts = (point?.label ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  return parts.slice(0, 2).join(', ') || 'Location'
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  if (seconds <= 0) return '0 min'
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

function numberOrNull(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const number = Number(text)
  return Number.isFinite(number) ? number : null
}

function trafficKey(live) {
  if (!live?.connected) return 'unavailable'
  if (['light', 'moderate', 'heavy'].includes(live.status)) return live.status
  const ratio = Number(live.averageRatio)
  if (!Number.isFinite(ratio)) return 'light'
  if (ratio > 1.6) return 'heavy'
  if (ratio > 1.11) return 'moderate'
  return 'light'
}

/** Summary plus full plan, as the journey history stores it. */
function buildJourneyPayload(plan, vehicle) {
  const startPoint = plan.points.find((point) => point.kind === 'start')
  const stopPoints = plan.points.filter((point) => point.kind === 'stop')
  const deliverySeconds = stopPoints.reduce(
    (sum, stop) => sum + stopDeliveryMinutes(stop) * 60,
    0,
  )
  const energy = estimateEnergy(plan.route.distanceMeters, vehicle)
  const modeInfo = modeDetails(vehicle.mode)

  return {
    title: `${startPoint ? displayName(startPoint) : 'Start'} → ${stopPoints.length} stop${
      stopPoints.length === 1 ? '' : 's'
    }`,
    startName: startPoint ? displayName(startPoint) : 'Starting location',
    destinations: stopPoints.map((point) => displayName(point)).join(' · '),
    stopCount: stopPoints.length,
    distanceMeters: plan.route.distanceMeters,
    durationSeconds: plan.route.durationSeconds + deliverySeconds,
    mode: vehicle.mode,
    modeLabel: modeInfo.label,
    fuelType: energy ? energy.fuelType : null,
    fuelLabel: energy ? energy.fuelLabel : null,
    fuelAmount: energy ? Number(energy.consumption.toFixed(3)) : null,
    energyCost: energy ? Number(energy.cost.toFixed(2)) : null,
    currency: energy ? energy.currency : null,
    plan: {
      ...plan,
      journeyId: undefined,
      vehicle,
    },
  }
}

export default function RouteMapPage() {
  const location = useLocation()
  const { token } = useAuth()
  const initialPlan = useMemo(() => location.state ?? readRoutePlan(), [location.state])

  const [plan, setPlan] = useState(initialPlan)
  const [focusKey, setFocusKey] = useState(null)
  const [routeView, setRouteView] = useState('both')
  const vehicle = useMemo(() => normaliseVehicle(initialPlan?.vehicle), [initialPlan])

  // Live journey state: `deliveredCount` stops of the current plan are done.
  const [journeyActive, setJourneyActive] = useState(false)
  const [journeyDone, setJourneyDone] = useState(false)
  const [deliveredCount, setDeliveredCount] = useState(0)
  const [deliveredStops, setDeliveredStops] = useState([])
  const [replanning, setReplanning] = useState(false)
  const [journeyMessage, setJourneyMessage] = useState('')
  const [journeyError, setJourneyError] = useState('')
  const replanningRef = useRef(false)

  // Map view state: phone full-screen map, 3D/360° view and navigation follow.
  const [mapFull, setMapFull] = useState(false)
  const [tilted, setTilted] = useState(false)
  const [mapStyle, setMapStyle] = useState(() => {
    try {
      return window.localStorage.getItem('irf.mapStyle') === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })
  const [locationRecenterToken, setLocationRecenterToken] = useState(0)
  const autoCentredRef = useRef(false)

  // A perspective view is the default while navigating; flat is the default
  // while planning. The 3D button still lets the user override this.
  useEffect(() => {
    queueMicrotask(() => setTilted(journeyActive))
  }, [journeyActive])

  useEffect(() => {
    try {
      window.localStorage.setItem('irf.mapStyle', mapStyle)
    } catch {
      // Ignore storage errors.
    }
  }, [mapStyle])

  function toggleMapStyle() {
    setMapStyle((value) => (value === 'dark' ? 'light' : 'dark'))
  }

  function recenterToLocation() {
    setLocationRecenterToken((value) => value + 1)
  }
  const [follow, setFollow] = useState(true)
  const [followKey, setFollowKey] = useState(0)

  // Optional live traffic and a calculated alternative route.
  const [live, setLive] = useState(null)
  const [liveError, setLiveError] = useState('')
  const [trafficBusy, setTrafficBusy] = useState('')
  const [alternative, setAlternative] = useState(null)
  const [alternativeWarning, setAlternativeWarning] = useState('')
  const [trafficNotice, setTrafficNotice] = useState('')

  const [saveState, setSaveState] = useState({ busy: false, error: '', saved: false })
  const journeyIdRef = useRef(initialPlan?.journeyId ?? null)
  const savedSignature = useRef('')

  const points = useMemo(() => plan?.points ?? [], [plan])
  const stops = useMemo(() => points.filter((point) => point.kind === 'stop'), [points])
  const start = useMemo(() => points.find((point) => point.kind === 'start'), [points])
  const focused = useMemo(
    () => stops.find((stop) => stop.key === focusKey) ?? null,
    [stops, focusKey],
  )

  const comparison = plan?.comparison
  const comparisonAvailable = Boolean(
    comparison?.available && comparison.before && comparison.after,
  )
  const originalGeometry = comparison?.routes?.originalGeometry ?? []
  const optimizedGeometry = comparison?.routes?.optimizedGeometry ?? []
  const hasBothRoutes =
    comparisonAvailable && originalGeometry.length > 1 && optimizedGeometry.length > 1
  const activeRouteView = hasBothRoutes ? routeView : 'optimized'
  const showOriginalRoute =
    hasBothRoutes && (activeRouteView === 'both' || activeRouteView === 'original')
  const showOptimizedRoute =
    !hasBothRoutes || activeRouteView === 'both' || activeRouteView === 'optimized'
  const stopNameByKey = useMemo(
    () => new Map(stops.map((stop) => [stop.key, displayName(stop)])),
    [stops],
  )

  const remainingStops = useMemo(
    () => stops.slice(Math.min(deliveredCount, stops.length)),
    [stops, deliveredCount],
  )
  const nextStop = remainingStops[0] ?? null
  const totalDelivered = deliveredStops.length + Math.min(deliveredCount, stops.length)
  const totalStops = totalDelivered + remainingStops.length

  /** Total time spent delivering at every destination. */
  const deliverySeconds = useMemo(
    () => stops.reduce((sum, stop) => sum + stopDeliveryMinutes(stop) * 60, 0),
    [stops],
  )
  const totalJourneySeconds = (plan?.route?.durationSeconds ?? 0) + deliverySeconds

  const estimated = useMemo(
    () => estimateEnergy(plan?.route?.distanceMeters ?? 0, vehicle),
    [plan, vehicle],
  )

  const timelineRows = useMemo(() => {
    const rows = deliveredStops.map((stop, index) => ({
      key: `done-${stop.key ?? index}-${index}`,
      stop,
      done: true,
      next: false,
      inPlan: false,
    }))
    stops.forEach((stop, index) => {
      const done = index < deliveredCount
      const next = journeyActive && !journeyDone && index === deliveredCount
      rows.push({
        key: stop.key ?? `stop-${index}`,
        stop,
        done,
        next,
        inPlan: true,
      })
    })
    return rows
  }, [deliveredStops, stops, deliveredCount, journeyActive, journeyDone])

  const doneKeys = useMemo(
    () => [
      ...deliveredStops.map((stop) => stop.key),
      ...stops.slice(0, Math.min(deliveredCount, stops.length)).map((stop) => stop.key),
    ],
    [deliveredStops, stops, deliveredCount],
  )

  const nextKey = journeyActive && !journeyDone && nextStop ? nextStop.key : null

  const saveSignature = useMemo(
    () =>
      JSON.stringify([
        plan?.route?.distanceMeters,
        plan?.route?.durationSeconds,
        plan?.points?.map((point) => `${point.key}:${point.order}`),
        vehicle,
      ]),
    [plan, vehicle],
  )

  const tracking = useJourneyTracking({
    active: journeyActive,
    geometry: plan?.route?.geometry ?? [],
    threshold: DEVIATION_METRES,
    onDeviation: handleDeviation,
  })

  // Valhalla navigation engine: live route, maneuvers, voice and rerouting.
  const [simulationOn, setSimulationOn] = useState(false)
  const simulation = useRouteSimulation({
    geometry: plan?.route?.geometry ?? [],
    enabled: simulationOn && journeyActive,
  })
  const livePosition = simulationOn ? simulation.position : tracking.position

  // Centre the map on the real GPS position the first time it is known, before
  // any route has been planned.
  useEffect(() => {
    if (journeyActive || plan || !livePosition || autoCentredRef.current) return
    autoCentredRef.current = true
    setLocationRecenterToken((value) => value + 1)
  }, [journeyActive, plan, livePosition])

  const navigation = useNavigationSession({
    active: journeyActive,
    token,
    mode: vehicle.mode,
    position: livePosition,
    accuracy: simulationOn ? 8 : tracking.accuracy,
    stops,
    deliveredCount,
  })

  // Heading for the rotating navigation map: the device compass direction when
  // the GPS reports one, otherwise the direction of the road ahead.
  const navHeading = useMemo(() => {
    if (!journeyActive) return null
    const gpsHeading = tracking.heading
    if (!simulationOn && gpsHeading !== null && Number.isFinite(Number(gpsHeading))) {
      return Number(gpsHeading)
    }
    return headingAlongRoute(
      navigation.route?.geometry ?? plan?.route?.geometry ?? [],
      navigation.nav?.progressMeters ?? 0,
    )
  }, [
    journeyActive,
    simulationOn,
    tracking.heading,
    plan,
    navigation.route,
    navigation.nav?.progressMeters,
  ])

  // While navigating, the map shows the live Valhalla line. The planned line is
  // used until the navigation route arrives, so the map is never empty.
  const mapRoute = useMemo(() => {
    if (!plan?.route) return null
    const geometry =
      journeyActive && navigation.route?.geometry?.length > 1
        ? navigation.route.geometry
        : plan.route.geometry
    return { ...plan.route, geometry, points: plan.points }
  }, [plan, journeyActive, navigation.route])

  // Each new or changed route is stored in the account once (then updated), so
  // "My Routes" and the dashboard show real history that survives a refresh.
  useEffect(() => {
    if (!plan?.route || !plan?.points?.length) return undefined
    if (saveSignature === savedSignature.current) return undefined

    const timer = window.setTimeout(async () => {
      savedSignature.current = saveSignature
      setSaveState({ busy: true, error: '', saved: false })
      try {
        const payload = buildJourneyPayload(plan, vehicle)
        const summary = journeyIdRef.current
          ? await updateJourneyRequest(token, journeyIdRef.current, payload)
          : await createJourneyRequest(token, payload)
        journeyIdRef.current = summary.id
        setPlan((current) => ({ ...current, journeyId: summary.id }))
        saveRoutePlan({ ...plan, journeyId: summary.id })
        setSaveState({ busy: false, error: '', saved: true })
      } catch (error) {
        // Let a later change (or a retry) try again.
        savedSignature.current = ''
        setSaveState({
          busy: false,
          error:
            error instanceof ApiError
              ? error.message
              : 'This route could not be saved to My Routes.',
          saved: false,
        })
      }
    }, 900)

    return () => window.clearTimeout(timer)
  }, [plan, vehicle, token, saveSignature])

  // Full-screen map: keep the page behind still and let Escape close it.
  useEffect(() => {
    if (!mapFull) return undefined
    const previousOverflow = document.body.style.overflow
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMapFull(false)
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mapFull])

  if (!plan?.route || !plan?.points?.length) {
    return <Navigate to="/planner" replace />
  }

  /* ---------------- live journey ---------------- */

  function isPhoneScreen() {
    return (
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(max-width: 900px)').matches)
    )
  }

  function startJourney() {
    if (totalDelivered >= totalStops && totalStops > 0) {
      setDeliveredStops([])
      setDeliveredCount(0)
    }
    // Speech needs this tap: Android Chrome blocks audio that is not user started.
    navigation.prepare()
    setSimulationOn(false)
    setJourneyDone(false)
    setJourneyError('')
    setJourneyMessage('')
    setFollow(true)
    setFollowKey((value) => value + 1)
    setTilted(true)
    // On a phone the navigation view takes the whole screen, like a maps app.
    if (isPhoneScreen()) setMapFull(true)
    setJourneyActive(true)
  }

  function stopJourney() {
    setJourneyActive(false)
    setJourneyMessage('')
    setJourneyError('')
    setFollow(true)
    setTilted(false)
    setMapFull(false)
    setSimulationOn(false)
  }

  /** On a phone, a tap on the map expands it to the whole screen. */
  function handleMapClick() {
    if (isPhoneScreen() && !mapFull) setMapFull(true)
  }

  function handleFollowBreak() {
    if (journeyActive) setFollow(false)
  }

  function recenterMap() {
    setFollow(true)
    setFollowKey((value) => value + 1)
  }

  function markDelivered() {
    if (!journeyActive) return
    if (!nextStop) {
      setJourneyMessage('Every stop on this route is delivered.')
      return
    }
    const stopNumber = totalDelivered + 1
    const stopName = displayName(nextStop)
    const completedAfter = totalDelivered + 1
    setDeliveredCount((count) => count + 1)
    if (completedAfter >= totalStops) {
      setJourneyActive(false)
      setJourneyDone(true)
      setJourneyMessage('All deliveries completed. Journey finished.')
      setJourneyError('')
      setFollow(true)
      setTilted(false)
      setMapFull(false)
    } else {
      setJourneyMessage(`Stop ${stopNumber} (${stopName}) marked as delivered.`)
    }
  }

  function stopPayload(stop) {
    return {
      id: stop.key,
      lat: stop.lat,
      lon: stop.lon,
      priority: stop.priority ?? null,
      deliveryMinutes: stopDeliveryMinutes(stop),
    }
  }

  function vehicleConditionPayload() {
    const motor = isMotorised(vehicle)
    return {
      mode: vehicle.mode,
      fuelType: motor ? vehicle.fuel : null,
      efficiency: motor ? numberOrNull(vehicle.efficiency) : null,
      pricePerUnit: motor ? numberOrNull(vehicle.price) : null,
      currency: 'INR',
    }
  }

  /**
   * Replans only the open stops from the driver's current position.
   * Completed stops are never sent, so they cannot come back into the route.
   */
  async function replanFromPosition(position, metres) {
    if (replanningRef.current) return false

    const doneCount = Math.min(deliveredCount, stops.length)
    const openStops = stops.slice(doneCount)
    if (openStops.length === 0) {
      setJourneyMessage('Every stop is delivered, so there is nothing left to replan.')
      return false
    }

    replanningRef.current = true
    setReplanning(true)
    setJourneyMessage('')
    setJourneyError('')

    try {
      const response = await journeyReplanRequest(token, {
        current: { lat: position.lat, lon: position.lon },
        remainingStops: openStops.map(stopPayload),
        mode: vehicle.mode,
        fuelType: isMotorised(vehicle) ? vehicle.fuel : null,
        efficiency: isMotorised(vehicle) ? numberOrNull(vehicle.efficiency) : null,
        pricePerUnit: isMotorised(vehicle) ? numberOrNull(vehicle.price) : null,
        currency: 'INR',
        thresholdMetres: DEVIATION_METRES,
        pinnedStopId: nextStop && metres <= 150 ? nextStop.key : null,
      })

      const byKey = new Map(openStops.map((stop) => [stop.key, stop]))
      const ordered = response.order.map((key) => byKey.get(key)).filter(Boolean)
      if (ordered.length !== openStops.length) {
        throw new Error('The replanned order did not match the open stops.')
      }

      const startPoint = {
        key: 'current',
        kind: 'start',
        order: 0,
        name: 'Your current location',
        label: `Recalculated from ${position.lat.toFixed(5)}, ${position.lon.toFixed(5)}`,
        lat: position.lat,
        lon: position.lon,
      }

      const route = await routeRequest(
        token,
        [startPoint, ...ordered].map((point) => ({ lat: point.lat, lon: point.lon })),
        vehicle.mode,
      )

      const next = {
        ...plan,
        route,
        comparison: null,
        points: [
          startPoint,
          ...ordered.map((stop, index) => ({
            ...stop,
            order: doneCount + index + 1,
          })),
        ],
        vehicle,
      }
      setDeliveredStops((current) => [...current, ...stops.slice(0, doneCount)])
      setDeliveredCount(0)
      setPlan(next)
      saveRoutePlan(next)
      setFocusKey(null)
      setJourneyMessage(response.reason)
      // A new route means a new camera follow from the driver's position.
      setFollow(true)
      setFollowKey((value) => value + 1)
      return true
    } catch (error) {
      setJourneyError(
        error instanceof ApiError
          ? error.message
          : 'The route could not be recalculated. Try again, or stop the journey.',
      )
      return false
    } finally {
      replanningRef.current = false
      setReplanning(false)
    }
  }

  /**
   * Called by the tracking hook after several consistent off-route fixes.
   * Only the open stops are optimized, so a delivered stop cannot come back.
   */
  function handleDeviation(position, metres) {
    // The Valhalla session reroutes through the open stops on its own. The
    // optimizer replan is only a fallback for when navigation could not start.
    if (navigation.route) return
    if (replanningRef.current) return
    replanFromPosition(position, metres)
  }

  /* ---------------- live traffic and alternative ---------------- */

  async function findAlternative(liveResponse) {
    if (!start || !liveResponse?.connected) return
    // Only a precise live fix may replace the planned starting point; a weak
    // or missing GPS signal must not move the start of the route.
    const canUsePosition =
      journeyActive && tracking.status === 'tracking' && Boolean(tracking.position)
    const position = canUsePosition ? tracking.position : null
    const completedCount = canUsePosition ? Math.min(deliveredCount, stops.length) : 0
    const openStops = canUsePosition ? stops.slice(completedCount) : stops
    if (openStops.length === 0) return

    setTrafficBusy('alternative')
    setAlternativeWarning('')
    setTrafficNotice('')

    try {
      const response = await applyConditionsRequest(token, {
        start: position
          ? { lat: position.lat, lon: position.lon }
          : { lat: start.lat, lon: start.lon },
        stops: openStops.map(stopPayload),
        ...vehicleConditionPayload(),
        condition: { type: 'live' },
        optimize: true,
        journeyActive: canUsePosition,
        completedCount,
      })

      if (!response.feasible) {
        setAlternative(null)
        setAlternativeWarning(
          liveResponse.roadClosureDetected
            ? 'An alternative route could not be calculated. The reported road closure may still affect this route.'
            : 'An alternative route could not be calculated. The current route is shown.',
        )
        return
      }

      const realChange = Boolean(response.detourUsed || response.orderChanged)
      if (!realChange) {
        setAlternative(null)
        setTrafficNotice('No alternative route was needed for the current traffic.')
        return
      }

      setAlternative({
        response,
        dynamic: canUsePosition,
        position,
        openStops,
        completedCount,
      })
    } catch (error) {
      setAlternative(null)
      setAlternativeWarning(
        error instanceof ApiError
          ? error.message
          : 'An alternative route could not be calculated right now.',
      )
    } finally {
      setTrafficBusy('')
    }
  }

  async function checkLiveTraffic() {
    if (trafficBusy) return
    setTrafficBusy('live')
    setLiveError('')
    setAlternative(null)
    setAlternativeWarning('')
    setTrafficNotice('')
    try {
      const response = await liveTrafficRequest(token, plan.route.geometry)
      setLive(response)
      const status = trafficKey(response)
      if (response.connected && (status === 'heavy' || response.roadClosureDetected)) {
        await findAlternative(response)
      }
    } catch (error) {
      setLiveError(
        error instanceof ApiError
          ? error.message
          : 'Live traffic could not be checked. Please try again.',
      )
    } finally {
      setTrafficBusy('')
    }
  }

  function applyAlternative() {
    if (!alternative) return
    const { response, dynamic, position, openStops, completedCount } = alternative
    try {
      const byKey = new Map(openStops.map((stop) => [stop.key, stop]))
      const ordered = response.order.map((key) => byKey.get(key)).filter(Boolean)
      if (ordered.length !== openStops.length) {
        throw new Error('The recalculated stop order did not match the stops.')
      }

      if (dynamic && position) {
        const startPoint = {
          key: 'current',
          kind: 'start',
          order: 0,
          name: 'Your current location',
          label: `Recalculated from ${position.lat.toFixed(5)}, ${position.lon.toFixed(5)}`,
          lat: position.lat,
          lon: position.lon,
        }
        const doneCount = Math.min(completedCount, stops.length)
        const nextStops = ordered.map((stop, index) => ({
          ...stop,
          order: doneCount + index + 1,
        }))
        const next = {
          ...plan,
          route: response.route,
          comparison: null,
          points: [startPoint, ...nextStops],
          vehicle,
        }
        setDeliveredStops((current) => [...current, ...stops.slice(0, doneCount)])
        setDeliveredCount(0)
        setPlan(next)
        saveRoutePlan(next)
      } else {
        const nextStops = ordered.map((stop, index) => ({
          ...stop,
          order: index + 1,
        }))
        const next = {
          ...plan,
          route: response.route,
          comparison: null,
          points: [start, ...nextStops],
          vehicle,
        }
        setPlan(next)
        saveRoutePlan(next)
      }

      setAlternative(null)
      setAlternativeWarning('')
      setTrafficNotice('Alternative route applied.')
      setFocusKey(null)
      setJourneyMessage('')
    } catch (error) {
      setAlternativeWarning(
        error instanceof ApiError
          ? error.message
          : 'The alternative route could not be applied. Please try again.',
      )
    }
  }

  function keepCurrentRoute() {
    setAlternative(null)
    setAlternativeWarning('')
    setTrafficNotice('Current route kept.')
  }

  const modeInfo = modeDetails(vehicle.mode)
  const startLabel = start ? displayName(start) : 'Starting point'
  const stopName = (key) => stopNameByKey.get(key) ?? 'Stop'
  const comparisonOrders = comparisonAvailable
    ? {
        original: [startLabel, ...(comparison.originalOrder ?? []).map(stopName)].join(
          ' → ',
        ),
        optimized: [startLabel, ...(comparison.optimizedOrder ?? []).map(stopName)].join(
          ' → ',
        ),
      }
    : null
  const orderHeading =
    !comparisonAvailable || comparison.changed
      ? 'Optimized Delivery Order'
      : 'Delivery Order'

  return (
    <AppShell active="planner" topbar={false}>
      <div
        className={`map-screen${mapFull ? ' map-screen--map-full' : ''}${
          journeyActive ? ' map-screen--navigating' : ''
        }`}
      >
        <div className="map-screen__stage">
          <RouteMap
            route={mapRoute}
            originalGeometry={hasBothRoutes ? originalGeometry : []}
            showOriginal={showOriginalRoute}
            showOptimized={showOptimizedRoute}
            focus={focused}
            done={doneKeys}
            next={nextKey}
            traffic={live?.connected ? live.samples : []}
            live={
              journeyActive && livePosition
                ? { lat: livePosition.lat, lon: livePosition.lon }
                : null
            }
            heading={navHeading}
            navigation={journeyActive}
            follow={follow}
            followKey={followKey}
            tilt={tilted ? 55 : 0}
            mapStyle={mapStyle}
            recenterToken={locationRecenterToken}
            onMapClick={handleMapClick}
            onFollowBreak={handleFollowBreak}
          />

          {journeyActive && (
            <NavigationHud
              nav={navigation.nav}
              hasRoute={Boolean(navigation.route?.maneuvers?.length)}
              state={navigation.state}
              waiting={!livePosition}
              status={simulationOn ? (livePosition ? 'tracking' : 'starting') : tracking.status}
              accuracy={simulationOn ? 8 : tracking.accuracy}
              error={navigation.error || tracking.error}
              notice={navigation.notice}
              rerouteFailed={navigation.rerouteFailed}
              nextStop={nextStop}
              remainingCount={remainingStops.length}
              deliveredCount={totalDelivered}
              totalCount={totalStops}
              voiceOn={!navigation.muted}
              voiceSupported={navigation.voiceSupported}
              onToggleVoice={navigation.toggleVoice}
              onRepeat={navigation.repeatInstruction}
              onTestVoice={navigation.testVoice}
              follow={follow}
              onRecenter={recenterMap}
              onDeliver={markDelivered}
              onStop={stopJourney}
              onRetry={navigation.retry}
              simulation={{
                enabled: simulationOn,
                playing: simulation.playing,
                speed: simulation.speed,
                offRoute: simulation.offRoute,
                onToggle: () => setSimulationOn((value) => !value),
                onPlay: simulation.play,
                onPause: simulation.pause,
                onReset: simulation.reset,
                onSpeed: simulation.setSpeed,
                onJump: () =>
                  simulation.jumpToTurn(navigation.nav?.nextManeuver?.index >= 0
                    ? navigation.nav.maneuvers[navigation.nav.nextManeuver.index]?.startMeters
                    : 0),
                onOffRoute: simulation.setOffRouteMode,
              }}
              message={journeyMessage}
            />
          )}

          {mapFull && !journeyActive && (
            <button
              type="button"
              className="map-screen__full-exit"
              onClick={() => setMapFull(false)}
            >
              <BackIcon />
              Route details
            </button>
          )}

          <div className="map-tools" role="group" aria-label="Map view">
            {livePosition && (
              <button
                type="button"
                className="map-tools__btn"
                onClick={recenterToLocation}
                title="Centre on my location"
                aria-label="Centre on my location"
              >
                <CrosshairIcon />
              </button>
            )}
            <button
              type="button"
              className="map-tools__btn"
              onClick={toggleMapStyle}
              title={mapStyle === 'dark' ? 'Switch to light map' : 'Switch to dark map'}
              aria-label={mapStyle === 'dark' ? 'Switch to light map' : 'Switch to dark map'}
              aria-pressed={mapStyle === 'dark'}
            >
              {mapStyle === 'dark' ? 'Light' : 'Dark'}
            </button>
            <button
              type="button"
              className="map-tools__btn"
              aria-pressed={tilted}
              onClick={() => setTilted((value) => !value)}
              title={tilted ? 'Switch to flat map' : 'Switch to 3D map view'}
              aria-label={tilted ? 'Switch to flat map' : 'Switch to 3D map view'}
            >
              3D
            </button>
            <button
              type="button"
              className="map-tools__btn"
              aria-pressed={mapFull}
              onClick={() => setMapFull((value) => !value)}
              title={mapFull ? 'Exit full screen map' : 'Show map in full screen'}
              aria-label={mapFull ? 'Exit full screen map' : 'Show map in full screen'}
            >
              {mapFull ? <CollapseIcon /> : <ExpandIcon />}
            </button>
          </div>

          {hasBothRoutes && (
            <div className="map-routes">
              <div className="map-routes__legend" aria-label="Map legend">
                <span>
                  <i className="map-routes__swatch map-routes__swatch--before" aria-hidden="true" />
                  Before (original)
                </span>
                <span>
                  <i className="map-routes__swatch map-routes__swatch--after" aria-hidden="true" />
                  After (optimized)
                </span>
              </div>
              <div className="map-routes__toggle" role="group" aria-label="Show routes on map">
                {ROUTE_VIEWS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="map-routes__button"
                    aria-pressed={activeRouteView === item.key}
                    onClick={() => setRouteView(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="map-screen__panel" aria-labelledby="route-map-title">
          <div className="map-screen__head">
            <Link className="map-screen__back" to="/planner">
              <BackIcon />
              Edit journey
            </Link>
            <h1 className="map-screen__title" id="route-map-title">
              {comparisonAvailable && !comparison.changed ? 'Route Results' : 'Optimized Route'}
            </h1>
            <p className="map-screen__save" role="status">
              {saveState.busy
                ? 'Saving to My Routes…'
                : saveState.error
                  ? saveState.error
                  : saveState.saved
                    ? 'Saved to My Routes'
                    : ''}
            </p>
          </div>

          <div className="map-screen__body">
            {/* A. Delivery partner */}
            <section className="rp-card partner" aria-labelledby="partner-title">
              <span className="partner__avatar" aria-hidden="true">
                <UserIcon />
              </span>
              <div className="partner__copy">
                <p className="rp-label" id="partner-title">
                  Delivery Partner
                </p>
                <p className="partner__name">{plan.driver?.name || 'Delivery partner'}</p>
                {plan.driver?.contact && (
                  <p className="partner__contact">{plan.driver.contact}</p>
                )}
              </div>
            </section>

            {/* B. Before vs after comparison (or summary for older saved routes) */}
            {comparisonAvailable ? (
              <RouteComparison comparison={comparison} vehicle={vehicle} />
            ) : (
              <section className="rp-section summary" aria-labelledby="summary-title">
                <h2 className="rp-heading" id="summary-title">
                  Journey Summary
                </h2>
                <dl className={`summary__grid${estimated ? '' : ' summary__grid--two'}`}>
                  <div className="summary__card">
                    <dt>
                      <RoadIcon />
                      Total distance
                    </dt>
                    <dd>{formatDistance(plan.route.distanceMeters)}</dd>
                  </div>
                  <div className="summary__card">
                    <dt>
                      <ClockIcon />
                      Estimated travel time
                    </dt>
                    <dd>{formatDuration(totalJourneySeconds)}</dd>
                  </div>
                  {estimated && (
                    <div className="summary__card summary__card--cost">
                      <dt>
                        <FuelIcon />
                        Estimated fuel cost
                      </dt>
                      <dd>{formatMoney(estimated.cost)}</dd>
                    </div>
                  )}
                </dl>
                {!estimated && (
                  <p className="summary__note">
                    {isMotorised(vehicle)
                      ? 'Fuel cost not calculated.'
                      : 'Walking uses no fuel.'}
                  </p>
                )}
                <p className="summary__note">
                  Before and after comparison is not available for this saved route.
                </p>
              </section>
            )}

            {/* C. Optimized delivery order */}
            <section className="rp-section order" aria-labelledby="order-title">
              <div className="order__head">
                <h2 className="rp-heading" id="order-title">
                  {orderHeading}
                </h2>
                {focused && (
                  <button
                    type="button"
                    className="order__showall"
                    onClick={() => setFocusKey(null)}
                  >
                    Show all
                  </button>
                )}
              </div>

              <ol className="timeline">
                <li className="timeline__item timeline__item--start">
                  <div className="timeline__row">
                    <span className="timeline__dot timeline__dot--start" aria-hidden="true" />
                    <div className="timeline__copy">
                      <p className="timeline__label">Starting point</p>
                      <p className="timeline__name">{startLabel}</p>
                    </div>
                  </div>
                </li>

                {timelineRows.map((row) => {
                  const stop = row.stop
                  const name = displayName(stop)
                  const detail = stop.label && stop.label !== name ? stop.label : ''
                  const clickable = row.inPlan
                  const rowClass = `timeline__row${clickable ? ' timeline__row--button' : ''}${
                    focused?.key === stop.key ? ' timeline__row--active' : ''
                  }`
                  const content = (
                    <>
                      <span
                        className={`timeline__dot${
                          row.done ? ' timeline__dot--done' : ''
                        }${row.next ? ' timeline__dot--next' : ''}`}
                        aria-hidden="true"
                      >
                        {row.done ? <CheckIcon /> : stop.order}
                      </span>
                      <span className="timeline__copy">
                        <span className="timeline__name-line">
                          <span className="timeline__name">{name}</span>
                          {row.done && (
                            <span className="timeline__badge timeline__badge--done">
                              Delivered
                            </span>
                          )}
                          {row.next && (
                            <span className="timeline__badge timeline__badge--next">
                              Next stop
                            </span>
                          )}
                        </span>
                        {detail && <span className="timeline__sub">{detail}</span>}
                        <span className="timeline__sub">
                          {row.done ? 'Completed' : `Stop time: ${deliveryLabel(stop)}`}
                        </span>
                      </span>
                    </>
                  )

                  return (
                    <li
                      key={row.key}
                      className={`timeline__item${row.done ? ' timeline__item--done' : ''}${
                        row.next ? ' timeline__item--next' : ''
                      }`}
                    >
                      {clickable ? (
                        <button
                          type="button"
                          className={rowClass}
                          onClick={() =>
                            setFocusKey(focusKey === stop.key ? null : stop.key)
                          }
                          aria-pressed={focusKey === stop.key}
                          aria-label={`Stop ${stop.order}: ${name} — show on map`}
                          title="Show this stop on the map"
                        >
                          {content}
                        </button>
                      ) : (
                        <div className={rowClass}>{content}</div>
                      )}
                    </li>
                  )
                })}

                <li className="timeline__item timeline__item--end">
                  <div className="timeline__row">
                    <span
                      className={`timeline__dot timeline__dot--end${
                        journeyDone ? ' timeline__dot--done' : ''
                      }`}
                      aria-hidden="true"
                    >
                      {journeyDone ? <CheckIcon /> : <FlagIcon />}
                    </span>
                    <div className="timeline__copy">
                      <p className="timeline__label">Journey completion</p>
                      <p className="timeline__name">
                        {journeyDone ? 'All deliveries completed' : 'End of route'}
                      </p>
                    </div>
                  </div>
                </li>
              </ol>

              {comparisonOrders && (
                <details className="order-compare">
                  <summary>Compare stop orders</summary>
                  <div className="order-compare__body">
                    <p className="order-compare__row">
                      <span className="order-compare__tag order-compare__tag--before">
                        Original
                      </span>
                      <span className="order-compare__path">{comparisonOrders.original}</span>
                    </p>
                    <p className="order-compare__row">
                      <span className="order-compare__tag order-compare__tag--after">
                        Optimized
                      </span>
                      <span className="order-compare__path">{comparisonOrders.optimized}</span>
                    </p>
                  </div>
                </details>
              )}
            </section>

            {/* D & E. Traffic & road alerts, then alternative route */}
            <TrafficAlertsPanel
              live={live}
              liveError={liveError}
              busy={trafficBusy}
              onCheckLive={checkLiveTraffic}
              alternative={alternative}
              alternativeWarning={alternativeWarning}
              trafficNotice={trafficNotice}
              onApplyAlternative={applyAlternative}
              onKeepCurrent={keepCurrentRoute}
            />

            {/* F. Main action */}
            <JourneyPanel
              active={journeyActive}
              done={journeyDone}
              status={tracking.status}
              position={tracking.position}
              accuracy={tracking.accuracy}
              replanning={replanning}
              message={journeyMessage}
              error={journeyError || tracking.error}
              onStart={startJourney}
              onStop={stopJourney}
              onDeliver={markDelivered}
              nextStop={nextStop}
              remainingCount={remainingStops.length}
              deliveredCount={totalDelivered}
              totalCount={totalStops}
            />

            <p className="map-screen__note">
              {plan.route.attribution} Travel mode: {modeInfo.label}.
            </p>
          </div>
        </aside>
      </div>
    </AppShell>
  )
}
