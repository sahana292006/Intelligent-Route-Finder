import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import AppShell from '../components/layout/AppShell'
import RouteMap from '../components/planner/RouteMap'
import JourneyPanel from '../components/planner/JourneyPanel'
import DemoJourneyPanel from '../components/planner/DemoJourneyPanel'
import RoadConditionsPanel from '../components/planner/RoadConditionsPanel'
import { useJourneyTracking } from '../hooks/useJourneyTracking'
import { useDemoJourney } from '../hooks/useDemoJourney'
import {
  AlertIcon,
  BackIcon,
  CheckIcon,
  ClockIcon,
  FuelIcon,
  PinIcon,
  RoadIcon,
  SparkIcon,
  UserIcon,
} from '../components/icons'
import { ApiError } from '../api/client'
import {
  applyConditionsRequest,
  journeyReplanRequest,
  liveTrafficRequest,
  optimizeRouteRequest,
  routeRequest,
} from '../api/geo'
import { createJourneyRequest, updateJourneyRequest } from '../api/journeys'
import { useAuth } from '../context/AuthContext'
import { clearRoutePlan, readRoutePlan, saveRoutePlan } from '../utils/routePlan'
import { pointAlongPolyline, polylineLength, snapToPolyline } from '../utils/geo'
import {
  FUELS,
  TRAVEL_MODES,
  allowedFuels,
  estimateEnergy,
  formatConsumption,
  formatMoney,
  isMotorised,
  modeDetails,
  normaliseVehicle,
  vehicleProblem,
} from '../utils/vehicle'
import './RouteMapPage.css'

const PRIORITY_LABELS = { high: 'High', medium: 'Medium', low: 'Low' }
const DELIVERY_LABELS = {
  10: '10 minutes',
  15: '15 minutes',
  20: '20 minutes',
  30: '30 minutes',
  45: '45 minutes',
  60: '1 hour',
}
const DEFAULT_DELIVERY_MINUTES = 10
const DEFAULT_THRESHOLD = 80

/** Radius of the simulated road stretch, matching the server defaults. */
function conditionRadius(type) {
  return type === 'road_closure' ? 60 : 150
}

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
  const [ready, setReady] = useState(false)
  const [focusKey, setFocusKey] = useState(null)
  const [vehicle, setVehicle] = useState(() => normaliseVehicle(initialPlan?.vehicle))
  const [vehicleBusy, setVehicleBusy] = useState(false)
  const [vehicleError, setVehicleError] = useState('')

  const [optimizing, setOptimizing] = useState(false)
  const [applying, setApplying] = useState(false)
  const [optimizeError, setOptimizeError] = useState('')
  const [result, setResult] = useState(null)
  // The order the user had before an optimization, kept so they can go back to it.
  const [originalPlan, setOriginalPlan] = useState(null)
  // The original and recalculated road routes after an optimized order is applied.
  const [appliedRoutes, setAppliedRoutes] = useState(null)

  // Journey state: the first `deliveredCount` stops of the current plan are done.
  const [journeyActive, setJourneyActive] = useState(false)
  const [deliveredCount, setDeliveredCount] = useState(0)
  const [deliveredStops, setDeliveredStops] = useState([])
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [replanning, setReplanning] = useState(false)
  const [journeyMessage, setJourneyMessage] = useState('')
  const [journeyError, setJourneyError] = useState('')
  const [replanLogs, setReplanLogs] = useState([])
  const replanningRef = useRef(false)

  // Road condition simulation / optional live traffic (separate from GPS and demo).
  const [conditionType, setConditionType] = useState('normal')
  const [zonePoint, setZonePoint] = useState(null)
  const [picking, setPicking] = useState(false)
  const [conditionBusy, setConditionBusy] = useState('')
  const [conditionError, setConditionError] = useState('')
  const [conditionResult, setConditionResult] = useState(null)
  const [activeCondition, setActiveCondition] = useState(null)
  const [live, setLive] = useState(null)
  const [liveError, setLiveError] = useState('')
  const [conditionNotice, setConditionNotice] = useState('')

  const [saveState, setSaveState] = useState({ busy: false, error: '', saved: false })
  const journeyIdRef = useRef(initialPlan?.journeyId ?? null)
  const savedSignature = useRef('')

  const points = useMemo(() => plan?.points ?? [], [plan])
  const stops = useMemo(() => points.filter((point) => point.kind === 'stop'), [points])
  const start = useMemo(() => points.find((point) => point.kind === 'start'), [points])
  const stopsByKey = useMemo(
    () => new Map(stops.map((stop) => [stop.key, stop])),
    [stops],
  )
  const focused = useMemo(
    () => stops.find((stop) => stop.key === focusKey) ?? null,
    [stops, focusKey],
  )

  const remainingStops = useMemo(
    () => stops.slice(Math.min(deliveredCount, stops.length)),
    [stops, deliveredCount],
  )
  const nextStop = remainingStops[0] ?? null

  /** Total time spent delivering at every destination. */
  const deliverySeconds = useMemo(
    () => stops.reduce((sum, stop) => sum + stopDeliveryMinutes(stop) * 60, 0),
    [stops],
  )
  const totalJourneySeconds = (plan?.route?.durationSeconds ?? 0) + deliverySeconds

  /** Remaining distance and time: route legs plus delivery time at open stops. */
  const remaining = useMemo(() => {
    const legs = plan?.route?.legs ?? []
    const done = Math.min(deliveredCount, stops.length)
    const openDeliverySeconds = stops
      .slice(done)
      .reduce((sum, stop) => sum + stopDeliveryMinutes(stop) * 60, 0)
    if (legs.length === stops.length) {
      let distance = 0
      let seconds = 0
      for (let index = done; index < legs.length; index += 1) {
        distance += legs[index]?.distanceMeters ?? 0
        seconds += legs[index]?.durationSeconds ?? 0
      }
      return { distance, seconds: seconds + openDeliverySeconds }
    }
    return {
      distance: plan?.route?.distanceMeters ?? 0,
      seconds: (plan?.route?.durationSeconds ?? 0) + openDeliverySeconds,
    }
  }, [plan, deliveredCount, stops])

  const estimated = useMemo(
    () => estimateEnergy(plan?.route?.distanceMeters ?? 0, vehicle),
    [plan, vehicle],
  )
  const appliedBeforeEnergy = useMemo(
    () => (appliedRoutes ? estimateEnergy(appliedRoutes.originalRoute.distanceMeters, vehicle) : null),
    [appliedRoutes, vehicle],
  )
  const appliedAfterEnergy = useMemo(
    () => (appliedRoutes ? estimateEnergy(appliedRoutes.optimizedRoute.distanceMeters, vehicle) : null),
    [appliedRoutes, vehicle],
  )
  const remainingEnergy = useMemo(
    () => estimateEnergy(remaining.distance, vehicle),
    [remaining.distance, vehicle],
  )
  const totalDelivered = deliveredStops.length + Math.min(deliveredCount, stops.length)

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
    demo: false,
    geometry: plan?.route?.geometry ?? [],
    threshold: Number(threshold) || DEFAULT_THRESHOLD,
    onDeviation: handleDeviation,
  })

  // Demo mode uses its own hook and state, separate from real GPS tracking.
  const demoGeometry = useMemo(() => plan?.route?.geometry ?? [], [plan])
  const demo = useDemoJourney({ geometry: demoGeometry, stops })
  const demoDoneKeys = useMemo(
    () => (demo.active ? stops.slice(0, demo.completed).map((stop) => stop.key) : []),
    [demo.active, demo.completed, stops],
  )
  // Keep the map's route object stable so the demo marker moves smoothly.
  const mapRoute = useMemo(
    () => (plan?.route ? { ...plan.route, points: plan.points } : null),
    [plan],
  )

  // Road stretch shown on the map: the selected simulation, or the applied one.
  const mapCondition = useMemo(() => {
    if (conditionType !== 'normal' && conditionType !== 'live' && zonePoint) {
      return {
        lat: zonePoint.lat,
        lon: zonePoint.lon,
        radiusMeters: conditionRadius(conditionType),
        closed: conditionType === 'road_closure',
      }
    }
    if (activeCondition && !activeCondition.live && Number.isFinite(activeCondition.lat)) {
      return {
        lat: activeCondition.lat,
        lon: activeCondition.lon,
        radiusMeters: activeCondition.radiusMeters ?? conditionRadius(activeCondition.type),
        closed: activeCondition.type === 'road_closure',
      }
    }
    return null
  }, [conditionType, zonePoint, activeCondition])

  // A dynamic route-change notice fades out after a short time.
  useEffect(() => {
    if (!conditionNotice) return undefined
    const timer = window.setTimeout(() => setConditionNotice(''), 12000)
    return () => window.clearTimeout(timer)
  }, [conditionNotice])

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

  if (!plan?.route || !plan?.points?.length) {
    return <Navigate to="/planner" replace />
  }

  /* ---------------- optimization ---------------- */

  async function runOptimize() {
    if (!start || stops.length < 2) return
    if (activeCondition) {
      setOptimizeError(
        'Road conditions are active. Use Re-optimize Route in Road conditions, or Reset Road Conditions first.',
      )
      return
    }
    const problem = vehicleProblem(vehicle)
    if (problem) {
      setOptimizeError(problem)
      return
    }

    setOptimizing(true)
    setOptimizeError('')
    setResult(null)
    setAppliedRoutes(null)
    try {
      const response = await optimizeRouteRequest(token, {
        start: { lat: start.lat, lon: start.lon },
        stops: remainingStops.map((stop) => ({
          id: stop.key,
          lat: stop.lat,
          lon: stop.lon,
          // null means the user left priority unselected: balanced optimization only.
          priority: stop.priority ?? null,
          deliveryMinutes: stopDeliveryMinutes(stop),
        })),
        vehicle,
      })
      setResult(response)
    } catch (error) {
      setOptimizeError(
        error instanceof ApiError
          ? error.message
          : 'We could not optimize this route right now. Please try again.',
      )
    } finally {
      setOptimizing(false)
    }
  }

  /** Recomputes the real road route in the suggested order before showing it. */
  async function applyOptimizedOrder() {
    if (!start || !result || !result.changed) return
    const ordered = result.order.map((key, index) => {
      const stop = stopsByKey.get(key)
      return stop ? { ...stop, order: index + 1 } : null
    })

    if (ordered.some((stop) => !stop) || ordered.length !== remainingStops.length) {
      setOptimizeError('The optimizer returned a stop we no longer have. Please run it again.')
      return
    }

    setApplying(true)
    setOptimizeError('')
    try {
      const route = await routeRequest(
        token,
        [start, ...ordered].map((point) => ({ lat: point.lat, lon: point.lon })),
        vehicle.mode,
      )
      const next = { ...plan, route, points: [start, ...ordered], vehicle }
      if (deliveredCount === 0) setOriginalPlan(plan)
      setDeliveredStops((current) => [
        ...current,
        ...stops.slice(0, Math.min(deliveredCount, stops.length)),
      ])
      setDeliveredCount(0)
      setPlan(next)
      saveRoutePlan(next)
      setAppliedRoutes({
        originalRoute: plan.route,
        optimizedRoute: route,
        priorityUsed: result.priorityUsed,
        tradeoff: result.tradeoff,
      })
      setResult(null)
      setFocusKey(null)
      setJourneyMessage('')
    } catch (error) {
      setOptimizeError(
        error instanceof ApiError
          ? error.message
          : 'We could not recalculate the route in the new order. Please try again.',
      )
    } finally {
      setApplying(false)
    }
  }

  function restoreOriginalOrder() {
    if (!originalPlan) return
    setPlan(originalPlan)
    saveRoutePlan(originalPlan)
    setOriginalPlan(null)
    setAppliedRoutes(null)
    setResult(null)
    setFocusKey(null)
    setDeliveredCount(0)
    setDeliveredStops([])
  }

  /* ---------------- vehicle ---------------- */

  /**
   * Efficiency and price only change the estimate. A new travel mode needs a new
   * road route, because it uses a different routing profile.
   */
  async function changeVehicle(patch) {
    const next = normaliseVehicle({ ...vehicle, ...patch })
    setVehicle(next)
    setVehicleError(vehicleProblem(next))

    const modeChanged = next.mode !== vehicle.mode
    if (!modeChanged) {
      const saved = { ...plan, vehicle: next }
      setPlan(saved)
      saveRoutePlan(saved)
      return
    }

    setVehicleBusy(true)
    setVehicleError('')
    try {
      const route = await routeRequest(
        token,
        plan.points.map((point) => ({ lat: point.lat, lon: point.lon })),
        next.mode,
      )
      const updated = { ...plan, route, vehicle: next }
      setPlan(updated)
      saveRoutePlan(updated)
      setAppliedRoutes(null)
      setResult(null)
      setJourneyMessage('')
      if (activeCondition) {
        // A new routing profile uses free-flow road times again, so the old
        // simulated condition is cleared instead of being shown on a new route.
        resetConditionState()
        setConditionNotice('')
      }
      setReplanLogs((logs) => [
        {
          id: Date.now(),
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          text: `Travel mode changed to ${modeDetails(next.mode).label}. The road route was recalculated with that profile.`,
        },
        ...logs,
      ].slice(0, 5))
    } catch (error) {
      setVehicleError(
        error instanceof ApiError
          ? error.message
          : 'The route could not be recalculated for this travel mode.',
      )
    } finally {
      setVehicleBusy(false)
    }
  }

  /* ---------------- journey ---------------- */

  function startJourney() {
    if (vehicleProblem(vehicle)) {
      setJourneyError(vehicleProblem(vehicle))
      return
    }
    // Real GPS tracking and the demo ride never run at the same time.
    if (demo.active) demo.stopDemo()
    setJourneyError('')
    setJourneyMessage('')
    setReplanLogs([])
    setJourneyActive(true)
  }

  function startDemo() {
    if (journeyActive) {
      setJourneyActive(false)
      setJourneyMessage('')
    }
    demo.startDemo()
  }

  function stopJourney() {
    setJourneyActive(false)
    setJourneyMessage('')
  }

  function log(text) {
    setReplanLogs((logs) => [
      {
        id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        text,
      },
      ...logs,
    ].slice(0, 5))
  }

  /* ---------------- road conditions ---------------- */

  function resetConditionState() {
    setActiveCondition(null)
    setConditionResult(null)
    setConditionType('normal')
    setZonePoint(null)
    setPicking(false)
    setLive(null)
    setLiveError('')
    setConditionError('')
  }

  function vehicleConditionPayload() {
    const motor = isMotorised(vehicle)
    return {
      mode: vehicle.mode,
      fuelType: motor ? vehicle.fuel : null,
      efficiency: motor ? Number(vehicle.efficiency) : null,
      pricePerUnit: motor ? Number(vehicle.price) : null,
      currency: 'INR',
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

  function conditionSpecFor(type, point = zonePoint) {
    if (type === 'live') return { type: 'live' }
    if (type === 'normal') return { type: 'normal' }
    return {
      type,
      lat: point?.lat ?? null,
      lon: point?.lon ?? null,
      radiusMeters: conditionRadius(type),
    }
  }

  function activeConditionSpec() {
    if (!activeCondition) return null
    if (activeCondition.live) return { type: 'live' }
    return {
      type: activeCondition.type,
      lat: activeCondition.lat,
      lon: activeCondition.lon,
      radiusMeters: activeCondition.radiusMeters ?? conditionRadius(activeCondition.type),
    }
  }

  function rememberCondition(response) {
    if (!response) {
      setActiveCondition(null)
      return
    }
    if (response.live) {
      setActiveCondition({
        type: 'live',
        label: response.conditionLabel,
        simulated: false,
        live: true,
        lat: null,
        lon: null,
        radiusMeters: null,
      })
      return
    }
    setActiveCondition({
      type: response.conditionType,
      label: response.conditionLabel,
      simulated: Boolean(response.simulated),
      live: false,
      lat: response.zoneCenter?.lat ?? zonePoint?.lat ?? null,
      lon: response.zoneCenter?.lon ?? zonePoint?.lon ?? null,
      radiusMeters: response.zoneRadiusMeters ?? conditionRadius(response.conditionType),
    })
  }

  function selectConditionType(nextType) {
    if (conditionBusy) return
    setConditionType(nextType)
    setConditionError('')
    setPicking(false)
    if (nextType === 'normal' || nextType === 'live') return
    if (!zonePoint) {
      const line = plan?.route?.geometry ?? []
      const along =
        line.length >= 2 ? pointAlongPolyline(line, polylineLength(line) * 0.3) : null
      if (along) setZonePoint({ lat: along.lat, lon: along.lon })
      else if (start) setZonePoint({ lat: start.lat, lon: start.lon })
    }
  }

  function handleMapPick(point) {
    if (!picking) return
    const line = plan?.route?.geometry ?? []
    const snapped = snapToPolyline(point, line) ?? point
    setZonePoint({ lat: snapped.lat, lon: snapped.lon })
    setPicking(false)
    setConditionError('')
  }

  function applyStaticConditionResponse(response, originStart, stopList) {
    const byKey = new Map(stopList.map((item) => [item.key, item]))
    const ordered = response.order.map((key) => byKey.get(key)).filter(Boolean)
    if (ordered.length !== stopList.length) {
      throw new Error('The recalculated stop order did not match the stops.')
    }
    const nextStops = ordered.map((item, index) => ({ ...item, order: index + 1 }))
    const next = { ...plan, route: response.route, points: [originStart, ...nextStops], vehicle }
    setPlan(next)
    saveRoutePlan(next)
    setResult(null)
    setAppliedRoutes(null)
    setFocusKey(null)
    setJourneyMessage('')
  }

  function applyDynamicConditionResponse(response, position, openStops, completedCount, demoWasActive) {
    const byKey = new Map(openStops.map((item) => [item.key, item]))
    const ordered = response.order.map((key) => byKey.get(key)).filter(Boolean)
    if (ordered.length !== openStops.length) {
      throw new Error('The recalculated stop order did not match the open stops.')
    }
    if (demoWasActive) demo.stopDemo()
    const startPoint = {
      key: 'current',
      kind: 'start',
      order: 0,
      name: 'Your current location',
      label: `Recalculated from ${position.lat.toFixed(5)}, ${position.lon.toFixed(5)}`,
      lat: position.lat,
      lon: position.lon,
    }
    const nextStops = ordered.map((item, index) => ({ ...item, order: index + 1 }))
    const done = Math.min(completedCount, stops.length)
    setDeliveredStops((current) => [...current, ...stops.slice(0, done)])
    setDeliveredCount(0)
    const next = { ...plan, route: response.route, points: [startPoint, ...nextStops], vehicle }
    setPlan(next)
    saveRoutePlan(next)
    setResult(null)
    setAppliedRoutes(null)
    setFocusKey(null)
    setJourneyMessage('')
  }

  async function runConditions(optimize, forcedType = conditionType) {
    if (conditionBusy) return
    const type = forcedType
    if (type === 'normal') {
      setConditionError('Choose a traffic or road condition first.')
      return
    }
    if (type === 'live') {
      if (!live?.connected) {
        setConditionError('Check live traffic first. Live traffic is not connected yet.')
        return
      }
    } else if (!zonePoint) {
      setConditionError('Pick the affected road stretch on the map first.')
      return
    }
    const problem = vehicleProblem(vehicle)
    if (problem) {
      setConditionError(problem)
      return
    }

    let dynamicMode = false
    let demoWasActive = false
    let position = null
    let openStops = stops
    let completedCount = 0
    const originStart = start

    if (journeyActive) {
      if (!tracking.position) {
        setConditionError(
          'Waiting for your latest GPS position before recalculating. Keep the journey active and try again.',
        )
        return
      }
      dynamicMode = true
      position = tracking.position
      completedCount = Math.min(deliveredCount, stops.length)
      openStops = stops.slice(completedCount)
      if (openStops.length === 0) {
        setConditionError('Every stop is delivered, so there is nothing left to recalculate.')
        return
      }
    } else if (demo.active) {
      if (!demo.position) {
        setConditionError('Demo mode has no simulated position yet. Try again in a moment.')
        return
      }
      completedCount = Math.min(demo.completed, stops.length)
      openStops = stops.slice(completedCount)
      if (openStops.length === 0) {
        setConditionError('Every stop is reached in demo mode, so there is nothing left to recalculate.')
        return
      }
      dynamicMode = true
      demoWasActive = true
      position = demo.position
    }

    setConditionBusy(optimize ? 'reopt' : 'apply')
    setConditionError('')
    try {
      const response = await applyConditionsRequest(token, {
        start: position
          ? { lat: position.lat, lon: position.lon }
          : { lat: start.lat, lon: start.lon },
        stops: openStops.map(stopPayload),
        ...vehicleConditionPayload(),
        condition: conditionSpecFor(type),
        optimize,
        journeyActive: dynamicMode,
        completedCount,
      })
      setConditionResult(response)
      if (!response.feasible) {
        setConditionNotice(response.message)
        if (dynamicMode) log(response.message)
        return
      }
      if (dynamicMode) {
        applyDynamicConditionResponse(response, position, openStops, completedCount, demoWasActive)
      } else {
        applyStaticConditionResponse(response, originStart, openStops)
      }
      rememberCondition(response)
      log(
        dynamicMode
          ? `${response.conditionLabel}: ${response.message}`
          : `Road condition applied (${response.conditionLabel})${
              response.orderChanged ? ' — stop order updated' : ''
            }.`,
      )
      if (dynamicMode) setConditionNotice(response.message)
    } catch (error) {
      setConditionError(
        error instanceof ApiError
          ? error.message
          : 'The road condition could not be applied. Please try again.',
      )
    } finally {
      setConditionBusy('')
    }
  }

  async function resetRoadConditions() {
    if (conditionBusy) return
    if (conditionType === 'normal' && !activeCondition) return
    const problem = vehicleProblem(vehicle)
    if (problem) {
      setConditionError(problem)
      return
    }
    setConditionBusy('reset')
    setConditionError('')
    try {
      const response = await applyConditionsRequest(token, {
        start: { lat: start.lat, lon: start.lon },
        stops: stops.map(stopPayload),
        ...vehicleConditionPayload(),
        condition: { type: 'normal' },
        optimize: false,
        journeyActive: false,
        completedCount: 0,
      })
      if (response.feasible && response.route) {
        const next = { ...plan, route: response.route, points: [start, ...stops], vehicle }
        setPlan(next)
        saveRoutePlan(next)
      }
      resetConditionState()
      setConditionResult(null)
      setConditionNotice('')
      setResult(null)
      setAppliedRoutes(null)
      setFocusKey(null)
      setJourneyMessage('')
      log('Road conditions reset. The route was recalculated with normal free-flow times.')
    } catch (error) {
      setConditionError(
        error instanceof ApiError
          ? error.message
          : 'Road conditions could not be reset. Please try again.',
      )
    } finally {
      setConditionBusy('')
    }
  }

  async function checkLiveTraffic() {
    if (conditionBusy) return
    setConditionBusy('live')
    setLiveError('')
    try {
      const response = await liveTrafficRequest(token, plan.route.geometry)
      setLive(response)
    } catch (error) {
      setLiveError(
        error instanceof ApiError
          ? error.message
          : 'Live traffic could not be checked. Please try again.',
      )
    } finally {
      setConditionBusy('')
    }
  }

  function markDelivered() {
    if (!journeyActive) return
    if (deliveredCount >= stops.length) {
      setJourneyMessage('Every stop on this route is already delivered.')
      return
    }
    const stop = stops[deliveredCount]
    setDeliveredCount((count) => count + 1)
    setJourneyMessage(
      `Stop ${deliveredCount + 1} (${displayName(stop)}) is delivered. Only open stops stay in the route.`,
    )
    log(`Stop ${deliveredCount + 1} (${displayName(stop)}) delivered.`)
  }

  /**
   * Replans only the open stops from `position`. Completed stops are never sent,
   * so they cannot come back into the route.
   */
  async function replanFromPosition(position, metres) {
    if (replanningRef.current) return false

    const openStops = stops.slice(Math.min(deliveredCount, stops.length))
    if (openStops.length === 0) {
      setJourneyMessage('Every stop is delivered, so there is nothing left to replan.')
      return false
    }

    const problem = vehicleProblem(vehicle)
    if (problem) {
      setJourneyError(problem)
      return false
    }

    replanningRef.current = true
    setReplanning(true)
    setJourneyMessage('')
    setJourneyError('')

    try {
      // With active road conditions, the deviation replan must also avoid the
      // closed or restricted stretch, so it uses the same condition engine.
      if (activeCondition && activeCondition.type !== 'normal') {
        const done = Math.min(deliveredCount, stops.length)
        const response = await applyConditionsRequest(token, {
          start: { lat: position.lat, lon: position.lon },
          stops: openStops.map(stopPayload),
          ...vehicleConditionPayload(),
          condition: activeConditionSpec(),
          optimize: true,
          journeyActive: true,
          completedCount: done,
        })
        setConditionResult(response)
        if (!response.feasible || !response.route) {
          setJourneyError(response.message)
          return false
        }
        applyDynamicConditionResponse(response, position, openStops, done, false)
        rememberCondition(response)
        setConditionNotice(response.message)
        log(`${Math.round(metres)} m off the plan. ${response.message}`)
        return true
      }

      const response = await journeyReplanRequest(token, {
        current: { lat: position.lat, lon: position.lon },
        remainingStops: openStops.map((stop) => ({
          id: stop.key,
          lat: stop.lat,
          lon: stop.lon,
          priority: stop.priority ?? null,
          deliveryMinutes: stopDeliveryMinutes(stop),
        })),
        mode: vehicle.mode,
        fuelType: isMotorised(vehicle) ? vehicle.fuel : null,
        efficiency: isMotorised(vehicle) ? Number(vehicle.efficiency) : null,
        pricePerUnit: isMotorised(vehicle) ? Number(vehicle.price) : null,
        currency: 'INR',
        thresholdMetres: Number(threshold) || DEFAULT_THRESHOLD,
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
        points: [startPoint, ...ordered.map((stop, index) => ({ ...stop, order: index + 1 }))],
        vehicle,
      }
      setDeliveredStops((current) => [
        ...current,
        ...stops.slice(0, Math.min(deliveredCount, stops.length)),
      ])
      setDeliveredCount(0)
      setPlan(next)
      saveRoutePlan(next)
      setResult(null)
      setFocusKey(null)
      setJourneyMessage(response.reason)
      log(`${Math.round(metres)} m off the plan. ${response.reason}`)
      return true
    } catch (error) {
      setJourneyError(
        error instanceof ApiError
          ? error.message
          : 'The route could not be recalculated. Try again, or end the journey.',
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
    if (replanningRef.current) return
    replanFromPosition(position, metres)
  }

  const modeInfo = modeDetails(vehicle.mode)
  const canRestore = originalPlan && deliveredCount === 0 && deliveredStops.length === 0

  const openForConditions = demo.active
    ? stops.slice(Math.min(demo.completed, stops.length)).length
    : journeyActive
      ? remainingStops.length
      : stops.length
  const canReoptimize =
    !conditionBusy &&
    conditionType !== 'normal' &&
    (conditionType === 'live' ? Boolean(live?.connected) : Boolean(zonePoint)) &&
    openForConditions > 0
  const reoptimizeHint = journeyActive
    ? 'During an active journey, re-optimization starts from your latest GPS position and keeps completed stops out of the route.'
    : demo.active
      ? 'During demo mode, re-optimization starts from the simulated bike position and keeps reached stops out of the route.'
      : 'Re-optimization compares stop orders under this condition and only replaces the current order when another order is genuinely better.'

  return (
    <AppShell active="planner" topbar={false}>
      <div className="map-screen">
        <div className={`map-screen__stage${demo.active ? ' map-screen__stage--demo' : ''}`}>
          <RouteMap
            route={mapRoute}
            focus={focused}
            done={demoDoneKeys}
            condition={mapCondition}
            traffic={live?.connected ? live.samples : []}
            picking={picking}
            onPick={handleMapPick}
            live={
              demo.active && demo.position
                ? {
                    lat: demo.position.lat,
                    lon: demo.position.lon,
                    simulated: true,
                    heading: demo.position.heading,
                  }
                : journeyActive && tracking.position
                  ? {
                      lat: tracking.position.lat,
                      lon: tracking.position.lon,
                      simulated: tracking.simulated,
                    }
                  : null
            }
          />

          {demo.active && (
            <div className="map-screen__demo-banner" role="status">
              <span className="map-screen__demo-badge">DEMO MODE</span>
              Simulated ride on the planned road route — not real GPS
            </div>
          )}

          {activeCondition && (
            <div
              className={`map-screen__condition-banner${
                demo.active ? ' map-screen__condition-banner--stacked' : ''
              }`}
              role="status"
            >
              <span
                className={`map-screen__condition-badge${
                  activeCondition.live ? ' map-screen__condition-badge--live' : ''
                }`}
              >
                {activeCondition.live ? 'LIVE DATA' : 'SIMULATION'}
              </span>
              {activeCondition.live
                ? `${activeCondition.label} — applied at approximate points along this route`
                : `${activeCondition.label} — simulated road condition, not live traffic`}
            </div>
          )}

          {picking && (
            <div className="map-screen__pick-hint" role="status">
              Click the orange route line to choose the affected road stretch
            </div>
          )}

          {conditionNotice && (
            <div className="map-screen__condition-toast" role="status">
              {conditionNotice}
            </div>
          )}

          {demo.active && demo.notification && (
            <div
              className={`map-screen__demo-toast${
                demo.status === 'finished' ? ' map-screen__demo-toast--done' : ''
              }`}
              role="status"
            >
              {demo.notification.text}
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
              Your route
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
            <dl className="map-screen__stats">
              <div className="map-screen__stat">
                <dt>
                  <RoadIcon />
                  Total distance
                </dt>
                <dd>{formatDistance(plan.route.distanceMeters)}</dd>
              </div>
              <div className="map-screen__stat">
                <dt>
                  <ClockIcon />
                  Total journey time
                </dt>
                <dd>{formatDuration(totalJourneySeconds)}</dd>
              </div>
            </dl>

            <p className="map-screen__mode">
              <span className={`map-screen__mode-dot map-screen__mode-dot--${vehicle.mode}`} />
              {modeInfo.label}
              {isMotorised(vehicle) ? ` · ${FUELS[vehicle.fuel]?.label}` : ' · no fuel'}
            </p>

            <section className="vehicle-card" aria-labelledby="vehicle-title">
              <div className="vehicle-card__head">
                <p className="map-screen__label" id="vehicle-title">
                  Vehicle and fuel
                </p>
                {vehicleBusy && (
                  <span className="vehicle-card__busy">
                    <span className="planner__btn-spinner" aria-hidden="true" />
                    Recalculating route…
                  </span>
                )}
              </div>

              <div className="vehicle-card__row">
                <label className="vehicle-card__field">
                  <span>Travel mode</span>
                  <select
                    className="vehicle-card__input"
                    value={vehicle.mode}
                    onChange={(event) => changeVehicle({ mode: event.target.value })}
                  >
                    {TRAVEL_MODES.map((mode) => (
                      <option key={mode.key} value={mode.key}>
                        {mode.label}
                      </option>
                    ))}
                  </select>
                </label>

                {isMotorised(vehicle) && (
                  <label className="vehicle-card__field">
                    <span>Fuel</span>
                    <select
                      className="vehicle-card__input"
                      value={vehicle.fuel}
                      onChange={(event) => changeVehicle({ fuel: event.target.value })}
                    >
                      {allowedFuels(vehicle.mode).map((key) => (
                        <option key={key} value={key}>
                          {FUELS[key].label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {isMotorised(vehicle) ? (
                <>
                  <div className="vehicle-card__row">
                    <label className="vehicle-card__field">
                      <span>
                        Efficiency <em>{FUELS[vehicle.fuel]?.efficiencyUnit}</em>
                      </span>
                      <input
                        className="vehicle-card__input"
                        type="number"
                        min="0.1"
                        max="200"
                        step="0.1"
                        inputMode="decimal"
                        value={vehicle.efficiency}
                        onChange={(event) => changeVehicle({ efficiency: event.target.value })}
                      />
                    </label>
                    <label className="vehicle-card__field">
                      <span>
                        Price <em>{FUELS[vehicle.fuel]?.priceLabel} (₹)</em>
                      </span>
                      <input
                        className="vehicle-card__input"
                        type="number"
                        min="0.01"
                        max="10000"
                        step="0.01"
                        inputMode="decimal"
                        value={vehicle.price}
                        onChange={(event) => changeVehicle({ price: event.target.value })}
                      />
                    </label>
                  </div>

                  {estimated ? (
                    <div className="vehicle-card__cost">
                      <p>
                        <span>
                          <FuelIcon /> Estimated {estimated.consumptionUnit}
                        </span>
                        <strong>
                          {formatConsumption(estimated.consumption, estimated.consumptionUnit)}
                        </strong>
                      </p>
                      <p>
                        <span>Estimated cost</span>
                        <strong>{formatMoney(estimated.cost)}</strong>
                      </p>
                      <p className="vehicle-card__note">
                        Estimate only: distance ÷ your {estimated.efficiencyUnit} value × your
                        price. Not measured consumption.
                      </p>
                    </div>
                  ) : (
                    <p className="vehicle-card__note">{vehicleProblem(vehicle)}</p>
                  )}
                </>
              ) : (
                <p className="vehicle-card__note">
                  Walking uses no fuel. You see distance and estimated walking time only.
                </p>
              )}

              {vehicleError && (
                <p className="vehicle-card__error" role="alert">
                  <AlertIcon />
                  {vehicleError}
                </p>
              )}
            </section>

            {plan.driver?.name && (
              <div className="map-screen__person">
                <span className="map-screen__person-icon" aria-hidden="true">
                  <UserIcon />
                </span>
                <div className="map-screen__person-copy">
                  <p className="map-screen__label">Delivery person</p>
                  <p className="map-screen__person-name">{plan.driver.name}</p>
                  {plan.driver.contact && (
                    <p className="map-screen__person-contact">{plan.driver.contact}</p>
                  )}
                </div>
              </div>
            )}

            <div className="map-screen__start">
              <span className="map-screen__start-dot" aria-hidden="true" />
              <div className="map-screen__start-copy">
                <p className="map-screen__label">Starting location</p>
                <p className="map-screen__value" title={start?.label}>
                  {start ? displayName(start) : 'Starting location'}
                </p>
              </div>
            </div>

            <div className="map-screen__stops-block">
              <div className="map-screen__stops-head">
                <p className="map-screen__label">Stops in visit order</p>
                <span className="map-screen__count">{remainingStops.length}</span>
                {focused && (
                  <button
                    type="button"
                    className="map-screen__showall"
                    onClick={() => setFocusKey(null)}
                  >
                    Show all
                  </button>
                )}
              </div>

              {totalDelivered > 0 && (
                <p className="map-screen__delivered">
                  <CheckIcon />
                  {totalDelivered} stop{totalDelivered === 1 ? '' : 's'} delivered — completed
                  stops stay out of the route.
                </p>
              )}

              <ol className="map-screen__stops">
                {stops.map((stop, index) => {
                  const demoState = demo.active
                    ? index < demo.completed
                      ? 'reached'
                      : index === demo.completed && demo.status !== 'finished'
                        ? 'in-progress'
                        : 'pending'
                    : null
                  const done = stop.order <= deliveredCount || demoState === 'reached'
                  return (
                    <li key={stop.key}>
                      <button
                        type="button"
                        className={`map-screen__stop${
                          focusKey === stop.key ? ' map-screen__stop--active' : ''
                        }${done ? ' map-screen__stop--done' : ''}${
                          demoState === 'in-progress' ? ' map-screen__stop--live-demo' : ''
                        }`}
                        onClick={() => setFocusKey(focusKey === stop.key ? null : stop.key)}
                        aria-pressed={focusKey === stop.key}
                        aria-label={`Stop ${stop.order}: ${displayName(stop)} — show on map`}
                        title="Show this stop on the map"
                      >
                        <span className="map-screen__stop-num" aria-hidden="true">
                          {done ? <CheckIcon /> : stop.order}
                        </span>
                        <span className="map-screen__stop-copy">
                          <span className="map-screen__stop-name" title={stop.label}>
                            {displayName(stop)}
                          </span>
                          <span className="map-screen__stop-tags">
                            {demoState && (
                              <span className={`map-screen__tag map-screen__tag--demo-${demoState}`}>
                                {demoState === 'reached'
                                  ? 'Reached'
                                  : demoState === 'in-progress'
                                    ? 'In Progress'
                                    : 'Pending'}
                              </span>
                            )}
                            <span
                              className={`map-screen__tag map-screen__tag--${
                                PRIORITY_LABELS[stop.priority] ? stop.priority : 'none'
                              }`}
                            >
                              {PRIORITY_LABELS[stop.priority]
                                ? `${PRIORITY_LABELS[stop.priority]} priority`
                                : 'No priority'}
                            </span>
                            <span className="map-screen__tag map-screen__tag--duration">
                              {deliveryLabel(stop)}
                            </span>
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>

            <RoadConditionsPanel
              selectedType={conditionType}
              onSelectType={selectConditionType}
              zonePoint={zonePoint}
              radiusMeters={
                conditionType === 'live' || conditionType === 'normal'
                  ? 150
                  : conditionRadius(conditionType)
              }
              picking={picking}
              onStartPick={() => {
                setPicking(true)
                setConditionError('')
              }}
              onCancelPick={() => setPicking(false)}
              onApply={() => runConditions(false)}
              onReoptimize={() => runConditions(true)}
              onReset={resetRoadConditions}
              onCheckLive={checkLiveTraffic}
              onApplyLive={() => runConditions(false, 'live')}
              busy={conditionBusy}
              error={conditionError}
              result={conditionResult}
              activeCondition={activeCondition}
              live={live}
              liveError={liveError}
              canReoptimize={canReoptimize}
              reoptimizeHint={reoptimizeHint}
              nameOfStop={(key) => {
                const stop = stopsByKey.get(key)
                return stop ? displayName(stop) : key
              }}
            />

            <DemoJourneyPanel
              demo={demo}
              stops={stops}
              onStart={startDemo}
              onPause={demo.pauseDemo}
              onResume={demo.resumeDemo}
              onStop={demo.stopDemo}
            />

            <JourneyPanel
              active={journeyActive}
              status={tracking.status}
              position={tracking.position}
              accuracy={tracking.accuracy}
              deviation={tracking.deviation}
              threshold={threshold}
              onThresholdChange={setThreshold}
              onStart={startJourney}
              onStop={stopJourney}
              onDeliver={markDelivered}
              nextStop={nextStop}
              remainingCount={remainingStops.length}
              deliveredCount={totalDelivered}
              replanning={replanning}
              message={journeyMessage}
              error={journeyError || tracking.error}
              logs={replanLogs}
              remainingDistance={remaining.distance}
              remainingSeconds={remaining.seconds}
              remainingEnergy={remainingEnergy}
            />

            <section className="opt" aria-labelledby="opt-title">
              <div className="opt__head">
                <p className="map-screen__label" id="opt-title">
                  Optimize route
                </p>
                <span className="opt__mode">{modeInfo.label}</span>
              </div>

              <button
                type="button"
                className="opt__btn"
                onClick={runOptimize}
                disabled={
                  optimizing || applying || remainingStops.length < 2 || Boolean(activeCondition)
                }
              >
                <SparkIcon />
                {optimizing ? 'Comparing stop orders…' : 'Optimize Route'}
              </button>

              <p className="opt__hint">
                {activeCondition
                  ? 'Road conditions are active. Use Re-optimize Route in Road conditions, or Reset Road Conditions first.'
                  : remainingStops.length < 2
                    ? 'Add at least two open destinations to re-order them.'
                    : 'Compares orders with a balanced score: distance, time, fuel and cost. Priority is optional and weighed against detours.'}
              </p>

              {canRestore && (
                <div className="opt__applied">
                  <p>
                    <CheckIcon />
                    Optimized order applied — the map and stop order now use it. Final figures come from the
                    recalculated road route.
                  </p>
                  {appliedRoutes && (
                    <div className="opt__compare opt__applied-compare">
                      <div className="opt__col">
                        <p className="opt__col-head">Your order</p>
                        <p className="opt__metric">
                          <span>Distance</span>
                          <strong>{formatDistance(appliedRoutes.originalRoute.distanceMeters)}</strong>
                        </p>
                        <p className="opt__metric">
                          <span>Total time</span>
                          <strong>
                            {formatDuration(
                              appliedRoutes.originalRoute.durationSeconds + deliverySeconds,
                            )}
                          </strong>
                        </p>
                        {appliedBeforeEnergy && (
                          <>
                            <p className="opt__metric">
                              <span>Fuel</span>
                              <strong>
                                {formatConsumption(
                                  appliedBeforeEnergy.consumption,
                                  appliedBeforeEnergy.consumptionUnit,
                                )}
                              </strong>
                            </p>
                            <p className="opt__metric">
                              <span>Cost</span>
                              <strong>{formatMoney(appliedBeforeEnergy.cost)}</strong>
                            </p>
                          </>
                        )}
                      </div>
                      <div className="opt__col opt__col--best">
                        <p className="opt__col-head">Applied road route</p>
                        <p className="opt__metric">
                          <span>Distance</span>
                          <strong>{formatDistance(appliedRoutes.optimizedRoute.distanceMeters)}</strong>
                        </p>
                        <p className="opt__metric">
                          <span>Total time</span>
                          <strong>
                            {formatDuration(
                              appliedRoutes.optimizedRoute.durationSeconds + deliverySeconds,
                            )}
                          </strong>
                        </p>
                        {appliedAfterEnergy && (
                          <>
                            <p className="opt__metric">
                              <span>Fuel</span>
                              <strong>
                                {formatConsumption(
                                  appliedAfterEnergy.consumption,
                                  appliedAfterEnergy.consumptionUnit,
                                )}
                              </strong>
                            </p>
                            <p className="opt__metric">
                              <span>Cost</span>
                              <strong>{formatMoney(appliedAfterEnergy.cost)}</strong>
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {appliedRoutes?.tradeoff && (
                    <p className="opt__tradeoff">{appliedRoutes.tradeoff}</p>
                  )}
                  <button type="button" className="opt__link" onClick={restoreOriginalOrder}>
                    Restore my original order
                  </button>
                </div>
              )}

              {optimizeError && (
                <p className="opt__error" role="alert">
                  <AlertIcon />
                  {optimizeError}
                </p>
              )}

              {result && (
                <div className="opt__result">
                  <p className="opt__title">
                    {result.changed
                      ? result.tradeoff
                        ? 'Priority order selected — trade-off explained'
                        : 'A better balanced order was found'
                      : 'Your order is already the best found'}
                  </p>

                  {result.tradeoff && <p className="opt__tradeoff">{result.tradeoff}</p>}

                  <div className="opt__compare">
                    <div className="opt__col">
                      <p className="opt__col-head">Your order</p>
                      <p className="opt__metric">
                        <span>Distance</span>
                        <strong>{formatDistance(result.original.distanceMeters)}</strong>
                      </p>
                      <p className="opt__metric">
                        <span>Total time</span>
                        <strong>{formatDuration(result.original.durationSeconds)}</strong>
                      </p>
                      {result.energy && (
                        <>
                          <p className="opt__metric">
                            <span>Fuel</span>
                            <strong>
                              {formatConsumption(
                                result.original.fuelAmount,
                                result.original.fuelUnit,
                              )}
                            </strong>
                          </p>
                          <p className="opt__metric">
                            <span>Cost</span>
                            <strong>{formatMoney(result.original.energyCost)}</strong>
                          </p>
                        </>
                      )}
                    </div>
                    <div className="opt__col opt__col--best">
                      <p className="opt__col-head">Optimized</p>
                      <p className="opt__metric">
                        <span>Distance</span>
                        <strong>{formatDistance(result.optimized.distanceMeters)}</strong>
                      </p>
                      <p className="opt__metric">
                        <span>Total time</span>
                        <strong>{formatDuration(result.optimized.durationSeconds)}</strong>
                      </p>
                      {result.energy && (
                        <>
                          <p className="opt__metric">
                            <span>Fuel</span>
                            <strong>
                              {formatConsumption(
                                result.optimized.fuelAmount,
                                result.optimized.fuelUnit,
                              )}
                            </strong>
                          </p>
                          <p className="opt__metric">
                            <span>Cost</span>
                            <strong>{formatMoney(result.optimized.energyCost)}</strong>
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <p className="opt__saved">
                    {result.changed
                      ? `Distance ${
                          result.savedDistanceMeters >= 0 ? 'saved' : 'added'
                        }: ${formatDistance(Math.abs(result.savedDistanceMeters))}. Total journey time ${
                          result.savedDurationSeconds >= 0 ? 'saved' : 'added'
                        }: ${formatDuration(Math.abs(result.savedDurationSeconds))}.`
                      : 'No better order was found for these stops.'}
                  </p>

                  <p className="opt__label">Suggested visit order</p>
                  <ol className="opt__order">
                    {result.order.map((key, index) => (
                      <li key={key}>
                        <span className="opt__order-num">{index + 1}</span>
                        <span className="opt__order-name">
                          {displayName(stopsByKey.get(key))}
                        </span>
                      </li>
                    ))}
                  </ol>

                  <ul className="opt__reasons">
                    {result.reasons
                      .filter((reason) => reason !== result.tradeoff)
                      .map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                  </ul>

                  <p className="opt__note">{result.note}</p>

                  <div className="opt__actions">
                    <button
                      type="button"
                      className="opt__apply"
                      onClick={applyOptimizedOrder}
                      disabled={!result.changed || applying}
                    >
                      {applying ? 'Recalculating route…' : 'Use optimized order'}
                    </button>
                    <button
                      type="button"
                      className="opt__dismiss"
                      onClick={() => setResult(null)}
                      disabled={applying}
                    >
                      Keep my order
                    </button>
                  </div>
                </div>
              )}
            </section>

            <p className="map-screen__note">{plan.route.attribution}</p>
          </div>

          <div className="map-screen__footer">
            <button
              type="button"
              className={`map-screen__action${ready ? ' map-screen__action--done' : ''}`}
              onClick={() => setReady(true)}
              disabled={ready}
            >
              {ready ? (
                <>
                  <CheckIcon />
                  Route ready
                </>
              ) : (
                <>
                  <PinIcon />
                  Route Ready
                </>
              )}
            </button>

            <p className="map-screen__status" role="status">
              {ready
                ? 'Journey marked ready for dispatch. Head back to the planner to plan another route.'
                : 'Check the stops on the map, then confirm the route.'}
            </p>

            {ready && (
              <Link className="map-screen__again" to="/planner" onClick={() => clearRoutePlan()}>
                Plan another route
              </Link>
            )}
          </div>
        </aside>
      </div>
    </AppShell>
  )
}
