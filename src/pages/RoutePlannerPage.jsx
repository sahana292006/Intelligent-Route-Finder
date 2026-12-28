import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppShell from '../components/layout/AppShell'
import LocationField from '../components/planner/LocationField'
import JourneyIllustration from '../components/planner/JourneyIllustration'
import PriorityPicker from '../components/planner/PriorityPicker'
import DurationStepper from '../components/planner/DurationStepper'
import TravelModePicker from '../components/planner/TravelModePicker'
import {
  AlertIcon,
  ArrowIcon,
  CheckIcon,
  ClockIcon,
  CrosshairIcon,
  FlagIcon,
  PhoneIcon,
  PinIcon,
  PlusIcon,
  RoadIcon,
  TrashIcon,
  UserIcon,
} from '../components/icons'
import { ApiError } from '../api/client'
import { geocodeRequest, optimizeRouteRequest, reverseGeocodeRequest, routeRequest } from '../api/geo'
import { useAuth } from '../context/AuthContext'
import { useVoiceInput } from '../hooks/useVoiceInput'
import { buildRouteComparison } from '../utils/comparison'
import { secureContextProblem } from '../utils/geo'
import { saveRoutePlan } from '../utils/routePlan'
import { DELIVERY_DURATIONS, PRIORITY_VALUES } from '../utils/stopOptions'
import { DEFAULT_VEHICLE, modeDetails, normaliseVehicle, optionalVehicleProblem } from '../utils/vehicle'
import './RoutePlannerPage.css'

const AREA_NAME = 'Davanagere, Karnataka'

/** Scrolls and focuses the first invalid field or message so Continue always responds visibly. */
function revealError(selector) {
  requestAnimationFrame(() => {
    const container = document.querySelector(selector)
    if (!container) return
    container.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const focusTarget = container.matches('input, button, select, textarea, [tabindex]')
      ? container
      : container.querySelector('input, button, select, textarea, [tabindex]')
    focusTarget?.focus?.({ preventScroll: true })
  })
}

/** One destination with optional priority and a default delivery duration. */
function newStop(id) {
  return { id, text: '', place: null, priority: null, deliveryMinutes: 10 }
}

/** The vehicle saved in the profile, else the empty four-wheeler default. */
function vehicleFromProfile(user) {
  if (!user?.defaultMode) return normaliseVehicle(DEFAULT_VEHICLE)
  return normaliseVehicle({
    mode: user.defaultMode,
    fuel: user.defaultFuel,
    efficiency: user.defaultEfficiency ?? '',
    price: user.defaultPrice ?? '',
  })
}

/** Warm circular delivery-person avatar for the planner header card. */
function DriverAvatar() {
  return (
    <svg viewBox="0 0 96 96" className="planner__avatar-svg" aria-hidden="true">
      <circle cx="48" cy="48" r="46" fill="#ffe6b0" />
      <circle cx="48" cy="48" r="46" fill="none" stroke="#f0b24a" strokeWidth="2" />
      <path d="M18 92c3-17 14-27 30-27s27 10 30 27" fill="#f28c18" />
      <path d="M37 63h22l6 19H31Z" fill="#e87516" />
      <path d="M40 57l8 8 8-8 4 5-12 10-12-10Z" fill="#fff4dc" opacity="0.9" />
      <circle cx="48" cy="38" r="15" fill="#f3b67e" />
      <path d="M33 35c0-10 7-17 15-17s15 7 15 17c-5-4-9-5-15-5s-10 1-15 5Z" fill="#4a2e0e" />
      <path d="M32 33c2-10 8-16 16-16s14 6 16 16l-6-3c-2-4-6-6-10-6s-8 2-10 6Z" fill="#f28c18" />
      <path d="M63 31c5 0 8 2 9 5l-10 1Z" fill="#e87516" />
      <circle cx="42.5" cy="39" r="1.7" fill="#4a2e0e" />
      <circle cx="53.5" cy="39" r="1.7" fill="#4a2e0e" />
      <path d="M43 45c3 3 7 3 10 0" stroke="#a8572d" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      <rect x="54" y="61" width="27" height="21" rx="3" fill="#f7c65b" stroke="#c98a2b" strokeWidth="1.5" />
      <path d="M54 68h27" stroke="#e2a43c" strokeWidth="1.4" />
      <path d="M64 61v21" stroke="#e2a43c" strokeWidth="1.4" />
    </svg>
  )
}

/** Thrown when a typed place cannot be used, so the message lands on that field. */
class FieldLookupError extends Error {
  constructor(field, message) {
    super(message)
    this.name = 'FieldLookupError'
    this.field = field
  }
}

/** Thrown when the geocoder found several real places and the user must choose. */
class PlaceChoiceNeeded extends Error {
  constructor(field) {
    super('Choose which of the matching places you meant.')
    this.name = 'PlaceChoiceNeeded'
    this.field = field
  }
}

/* ---------------- Page ---------------- */

export default function RoutePlannerPage() {
  const { user, token } = useAuth()
  const navigate = useNavigate()

  const [driver, setDriver] = useState({ name: user?.fullName ?? '', contact: user?.phone ?? '' })
  // `source` keeps a GPS fix separate from a manually typed place, so an old
  // GPS location is never reused when a fresh request fails.
  const [start, setStart] = useState({ text: '', place: null, source: null })
  const [stops, setStops] = useState(() => [newStop('stop-1')])
  const [vehicle, setVehicle] = useState(() => vehicleFromProfile(user))
  const [errors, setErrors] = useState({ name: '', start: '', stops: {}, meta: {}, vehicle: '', form: '' })
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [gpsStatus, setGpsStatus] = useState('idle')
  const [gpsError, setGpsError] = useState('')
  const [gpsFix, setGpsFix] = useState(null)
  const [choices, setChoices] = useState(null)
  const [lookupBusy, setLookupBusy] = useState(null)
  const [voiceLang, setVoiceLang] = useState('en-IN')

  // Identifies the newest location request, so late callbacks are ignored.
  const gpsRequest = useRef(0)
  const gpsWatch = useRef(null)
  const gpsRefineTimer = useRef(null)
  const nextId = useRef(2)
  const addButtonRef = useRef(null)
  const submittingRef = useRef(false)

  // Voice input fills only the field whose microphone was pressed. It never
  // submits the form and stays separate from GPS location detection.
  const voice = useVoiceInput({ lang: voiceLang, onText: handleVoiceText })

  function stopGpsWatch() {
    if (gpsWatch.current !== null) {
      navigator.geolocation?.clearWatch?.(gpsWatch.current)
      gpsWatch.current = null
    }
    if (gpsRefineTimer.current !== null) {
      window.clearTimeout(gpsRefineTimer.current)
      gpsRefineTimer.current = null
    }
  }

  useEffect(
    () => () => {
      if (gpsWatch.current !== null) navigator.geolocation?.clearWatch?.(gpsWatch.current)
      if (gpsRefineTimer.current !== null) window.clearTimeout(gpsRefineTimer.current)
    },
    [],
  )

  useEffect(() => {
    if (!busy) return undefined
    window.scrollTo({ top: 0, behavior: 'smooth' })
    return undefined
  }, [busy])

  const stopError = (id) => errors.stops[id] ?? ''

  const clearFieldError = (field, id) =>
    setErrors((current) => {
      if (field === 'form') return current.form ? { ...current, form: '' } : current
      if (field === 'start')
        return current.start || current.form ? { ...current, start: '', form: '' } : current
      if (field === 'name')
        return current.name || current.form ? { ...current, name: '', form: '' } : current
      const nextStops = { ...current.stops }
      delete nextStops[id]
      return { ...current, stops: nextStops, form: '' }
    })

  const setFieldError = (field, message, id) =>
    setErrors((current) => {
      if (field === 'start') return { ...current, start: message }
      if (field === 'name') return { ...current, name: message }
      return { ...current, stops: { ...current.stops, [id]: message } }
    })

  /* ---------------- editing ---------------- */

  function handleVoiceText(targetId, text) {
    if (targetId === 'start') {
      setStart({ text, place: null, source: text.trim() ? 'manual' : null })
      setGpsError('')
      setGpsStatus('idle')
      setGpsFix(null)
      setChoices((current) => (current?.fieldId === 'start' ? null : current))
      clearFieldError('start')
      return
    }
    setStops((current) =>
      current.map((stop) => (stop.id === targetId ? { ...stop, text, place: null } : stop)),
    )
    setChoices((current) => (current?.fieldId === targetId ? null : current))
    clearFieldError('stops', targetId)
  }

  const updateStart = (text) => {
    setStart({ text, place: null, source: text.trim() ? 'manual' : null })
    setGpsError('')
    setGpsStatus('idle')
    setGpsFix(null)
    setChoices((current) => (current?.fieldId === 'start' ? null : current))
    clearFieldError('start')
    voice.clearError('start')
  }

  const updateStop = (id, text) => {
    setStops((current) =>
      current.map((stop) => (stop.id === id ? { ...stop, text, place: null } : stop)),
    )
    setChoices((current) => (current?.fieldId === id ? null : current))
    clearFieldError('stops', id)
    voice.clearError(id)
  }

  const addStop = () => {
    const stop = newStop(`stop-${nextId.current}`)
    nextId.current += 1
    setStops((current) => [...current, stop])
    setErrors((current) => (current.form ? { ...current, form: '' } : current))
    requestAnimationFrame(() => document.getElementById(`${stop.id}-input`)?.focus())
  }

  const updateStopMeta = (id, patch) => {
    setStops((current) =>
      current.map((stop) => (stop.id === id ? { ...stop, ...patch } : stop)),
    )
    setErrors((current) => {
      if (!current.meta[id] && !current.form) return current
      const nextMeta = { ...current.meta }
      delete nextMeta[id]
      return { ...current, meta: nextMeta, form: '' }
    })
  }

  const removeStop = (id) => {
    setStops((current) => current.filter((stop) => stop.id !== id))
    setErrors((current) => {
      const nextStops = { ...current.stops }
      delete nextStops[id]
      return { ...current, stops: nextStops, form: '' }
    })
  }

  const resetAll = () => {
    setDriver({ name: user?.fullName ?? '', contact: user?.phone ?? '' })
    setStart({ text: '', place: null, source: null })
    setStops([newStop(`stop-${nextId.current}`)])
    nextId.current += 1
    setErrors({ name: '', start: '', stops: {}, meta: {}, vehicle: '', form: '' })
    setVehicle(vehicleFromProfile(user))
    setGpsError('')
    setGpsStatus('idle')
    setGpsFix(null)
    setChoices(null)
    setLookupBusy(null)
    voice.cancel()
    voice.clearError()
    gpsRequest.current += 1
    stopGpsWatch()
  }

  /* ---------------- geocoding ---------------- */

  /** True when the returned place clearly mentions what the user typed. */
  function matchesTypedText(place, typed) {
    const tokens = typed
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3)
    if (!tokens.length) return true
    const haystack = `${place.name ?? ''} ${place.label ?? ''}`.toLowerCase()
    return tokens.every((token) => haystack.includes(token))
  }

  const setPlaceForField = (fieldId, place) => {
    if (fieldId === 'start') setStart((current) => ({ ...current, place }))
    else
      setStops((current) =>
        current.map((stop) => (stop.id === fieldId ? { ...stop, place } : stop)),
      )
  }

  const clearLookupError = (fieldId) => {
    if (fieldId === 'start') clearFieldError('start')
    else clearFieldError('stops', fieldId)
  }

  const showLookupError = (fieldId, message) => {
    if (fieldId === 'start') setFieldError('start', message)
    else setFieldError('stops', message, fieldId)
  }

  async function fetchCandidates(text, fieldId) {
    try {
      return await geocodeRequest(token, text.trim())
    } catch (error) {
      if (error instanceof ApiError) throw new FieldLookupError(fieldId, error.message)
      throw error
    }
  }

  /**
   * One result that clearly matches is used straight away. Anything else — several
   * real matches, or a single result that does not mention what was typed — is
   * offered to the user instead of silently taking the first hit.
   */
  function applyCandidates(fieldId, candidates, typed) {
    if (!candidates.length) {
      throw new FieldLookupError(
        fieldId,
        `We couldn't find “${typed}”. Check the spelling or pick a suggestion.`,
      )
    }

    if (candidates.length === 1 && !candidates[0].needsResolve && matchesTypedText(candidates[0], typed)) {
      setPlaceForField(fieldId, candidates[0])
      setChoices(null)
      clearLookupError(fieldId)
      return true
    }

    setChoices({ fieldId, options: candidates, typed })
    return false
  }

  async function chooseCandidate(option) {
    if (!choices) return
    const { fieldId } = choices
    if (!option.needsResolve) {
      selectPlace(fieldId, option)
      clearLookupError(fieldId)
      return
    }

    setLookupBusy(fieldId)
    try {
      const place = await resolveSuggestion(option)
      selectPlace(fieldId, place)
      clearLookupError(fieldId)
    } catch (error) {
      showLookupError(fieldId, error.message)
    } finally {
      setLookupBusy(null)
    }
  }

  /** A suggestion chosen straight from the typing dropdown. */
  async function pickSuggestion(fieldId, option) {
    if (!option.needsResolve) {
      selectPlace(fieldId, option)
      return
    }

    setLookupBusy(fieldId)
    try {
      const place = await resolveSuggestion(option)
      selectPlace(fieldId, place)
      clearLookupError(fieldId)
    } catch (error) {
      showLookupError(fieldId, error.message)
    } finally {
      setLookupBusy(null)
    }
  }

  /** Enter in a location field searches the typed address right away. */
  async function searchField(fieldId) {
    const typed =
      fieldId === 'start'
        ? start.text.trim()
        : (stops.find((stop) => stop.id === fieldId)?.text ?? '').trim()
    if (!typed) return

    setLookupBusy(fieldId)
    setChoices(null)
    try {
      const candidates = await fetchCandidates(typed, fieldId)
      applyCandidates(fieldId, candidates, typed)
    } catch (error) {
      showLookupError(
        fieldId,
        error instanceof FieldLookupError
          ? error.message
          : 'We could not look that up right now. Please try again, or type a different place.',
      )
    } finally {
      setLookupBusy(null)
    }
  }

  /**
   * A suggestion may be a name from the OpenStreetMap index (no coordinates yet).
   * Such a name is sent to the geocoder once, and the geocoder's own coordinates
   * are used — names come from the index, every coordinate from the geocoder.
   */
  async function resolveSuggestion(option) {
    if (!option?.needsResolve) return option

    const candidates = await fetchCandidates(option.name, 'form')
    const match =
      candidates.find((candidate) => candidate.name === option.name) ??
      candidates.find((candidate) => matchesTypedText(candidate, option.name)) ??
      (candidates.length === 1 ? candidates[0] : null)

    if (!match || match.needsResolve) {
      throw new FieldLookupError(
        'form',
        `We found “${option.name}” in OpenStreetMap's name list but could not get its coordinates. `
          + 'Please pick another suggestion or type the full address.',
      )
    }
    return match
  }

  /**
   * A real geocoder match was picked from the suggestion list. Its own latitude
   * and longitude are stored as they are — no second lookup can swap the place.
   */
  function selectPlace(fieldId, place) {
    const text = place.name || place.label
    if (fieldId === 'start') {
      setStart({ text, place, source: 'manual' })
      clearFieldError('start')
      setGpsError('')
      setGpsFix(null)
      setGpsStatus('idle')
    } else {
      setStops((current) =>
        current.map((stop) => (stop.id === fieldId ? { ...stop, text, place } : stop)),
      )
      clearFieldError('stops', fieldId)
    }
    setChoices(null)
    setErrors((current) => (current.form ? { ...current, form: '' } : current))
  }

  /**
   * Live suggestion lookup for the field. A name-only suggestion cannot be stored
   * as a place, so it is resolved first; submitting reports its own failures.
   */
  const searchCandidates = useCallback(
    (text) => geocodeRequest(token, text.trim()),
    [token],
  )

  /**
   * Same lookup, but attributes any API failure (not found, outside Davanagere,
   * service trouble) to the field it came from so the message sits next to it.
   */
  async function resolvePlace(text, fieldId) {
    const typed = text.trim()
    const candidates = await fetchCandidates(typed, fieldId)

    if (!candidates.length) {
      throw new FieldLookupError(
        fieldId,
        `We couldn't find “${typed}”. Check the spelling or pick a suggestion.`,
      )
    }

    if (candidates.length === 1 && !candidates[0].needsResolve && matchesTypedText(candidates[0], typed)) {
      return candidates[0]
    }

    setChoices({ fieldId, options: candidates, typed })
    throw new PlaceChoiceNeeded(fieldId)
  }

  /* ---------------- GPS ---------------- */

  async function useMyLocation() {
    // Every press starts a new request and invalidates any earlier one, so a slow
    // callback from a previous press can never write an old position into the form.
    const requestId = gpsRequest.current + 1
    gpsRequest.current = requestId
    stopGpsWatch()

    setGpsStatus('locating')
    setGpsError('')
    setGpsFix(null)
    setChoices(null)
    // Drop the previously confirmed place (and its coordinates). An earlier GPS
    // address is cleared as well, so a failed request cannot leave the old GPS
    // location in the field to be reused. Manual typing is left alone.
    setStart((current) => ({
      text: current.source === 'gps' ? '' : current.text,
      place: null,
      source: current.source === 'manual' ? 'manual' : null,
    }))

    // A phone that opened the app over plain http:// on the home Wi-Fi is on an
    // insecure address, and Chrome then refuses every location call. Say that
    // first, so the user is not sent looking for a permission that is fine.
    const insecure = secureContextProblem()
    if (insecure) {
      rejectFix(insecure)
      return
    }

    if (!navigator.geolocation) {
      setGpsStatus('error')
      setGpsError('This browser cannot share a location. Please type the starting location.')
      return
    }

    // Ask the browser what it already knows about permission, so a blocked site
    // gets an explanation instead of a prompt that can never appear.
    try {
      const permission = await navigator.permissions?.query?.({ name: 'geolocation' })
      if (gpsRequest.current !== requestId) return
      if (permission?.state === 'denied') {
        gpsRequest.current += 1
        setGpsStatus('denied')
        setGpsError(
          'Location permission is blocked for this site. Open the padlock (or site settings) in the address bar, allow Location, then press the button again — or type the starting location manually.',
        )
        return
      }
    } catch {
      // Some browsers do not support querying geolocation permission; just ask.
    }

    if (gpsRequest.current !== requestId) return

    // Some browsers leave the call pending while a permission prompt is open,
    // so the button must not stay on "Finding you…" forever.
    const watchdog = window.setTimeout(() => {
      if (gpsRequest.current !== requestId) return
      gpsRequest.current += 1
      stopGpsWatch()
      setGpsStatus('error')
      setGpsError('Getting your location took too long. Please try again or type it manually.')
    }, 25000)

    // Only the newest fix may write the address. A slow, coarse lookup must not
    // overwrite the result of a newer, more precise fix.
    let commitSeq = 0
    const MAX_FIX_AGE_MS = 30000
    // A network or Wi-Fi position can be hundreds of metres or more away, so
    // only a reasonably precise fix may become the starting location.
    const MAX_USABLE_ACCURACY_METRES = 100
    const fixAccuracy = (position) =>
      Math.max(0, Number(position?.coords?.accuracy) || 0)

    /** Clears GPS state and shows why a fix was not used, never a wrong place. */
    function rejectFix(message) {
      stopGpsWatch()
      setGpsFix(null)
      setStart((current) =>
        current.source === 'manual'
          ? { ...current, place: null }
          : { text: '', place: null, source: null },
      )
      setGpsStatus('error')
      setGpsError(message)
    }

    /** Stores one device position: coordinates first, then its map name. */
    async function commit(position) {
      if (gpsRequest.current !== requestId) return
      const seq = commitSeq + 1
      commitSeq = seq

      // Always this request's own coordinates, never a saved or default point.
      const lat = Number(position.coords.latitude.toFixed(6))
      const lon = Number(position.coords.longitude.toFixed(6))
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        rejectFix('Your device returned an invalid position. Please try again or type the starting location manually.')
        return
      }
      const accuracy = Math.max(1, Math.round(position.coords.accuracy || 0))
      const fixTime = Number(position.timestamp)
      const ageMs = Number.isFinite(fixTime) ? Math.max(0, Date.now() - fixTime) : 0

      // maximumAge: 0 asks the browser for a fresh fix, but some platforms can
      // still hand back an old cached position. A stale reading is never used.
      if (ageMs > MAX_FIX_AGE_MS) {
        rejectFix(
          'Your browser returned an old position, so it was not used. Press the button again to get a fresh fix, or type the starting location manually.',
        )
        return
      }

      try {
        const place = await reverseGeocodeRequest(token, { lat, lon })
        if (gpsRequest.current !== requestId || seq !== commitSeq) return
        // A laptop or desktop often gets a network location from a different
        // city. The planner serves Davanagere, so a place outside it is not
        // accepted as the starting location.
        if (place.inArea === false) {
          rejectFix(
            `Your device reports your location outside Davanagere (${place.label}). Computers often use network location, which can be far from where you really are. Check that location services are on, or type the starting location manually.`,
          )
          return
        }
        setGpsFix({ lat, lon, accuracy, ageMs, at: Date.now() })
        // Name it from the fresh coordinates, and keep those exact coordinates
        // for the route (not a nearby geocoder point).
        setStart({
          text: place.label,
          place: { ...place, lat, lon, accuracy },
          source: 'gps',
        })
        setGpsStatus('ready')
        setGpsError('')
        clearFieldError('start')
      } catch (error) {
        if (gpsRequest.current !== requestId || seq !== commitSeq) return
        setGpsFix({ lat, lon, accuracy, ageMs, at: Date.now() })
        // The coordinates are still the device's own, so the route stays usable
        // even when OpenStreetMap cannot name the spot. Show the locality name
        // only if there is one, plus the exact coordinates — never a guessed street.
        const label = `My location (${lat.toFixed(5)}, ${lon.toFixed(5)})`
        setStart({
          text: label,
          place: { name: 'My location', label, lat, lon, accuracy, inArea: true },
          source: 'gps',
        })
        setGpsStatus('ready')
        setGpsError(
          error instanceof ApiError
            ? `${error.message} The route still uses your device's coordinates.`
            : 'Your position was found but its address could not be read, so the coordinates are shown instead.',
        )
        clearFieldError('start')
      }
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (gpsRequest.current !== requestId) return
        window.clearTimeout(watchdog)

        const accuracy = fixAccuracy(position)
        if (accuracy > 0 && accuracy <= MAX_USABLE_ACCURACY_METRES) {
          commit(position)
          return
        }

        // A Wi-Fi or phone-mast fix can be far off. Do not fill the field with
        // it: wait briefly for a better GPS fix and use only a precise one.
        setGpsStatus('refining')
        let best = position
        let settled = false
        const stopWithCoarseMessage = () => {
          if (settled || gpsRequest.current !== requestId) return
          settled = true
          const metres = Math.round(fixAccuracy(best) || accuracy)
          rejectFix(
            metres > 0
              ? `Your device could only locate you to about ±${Math.max(1, metres)} m. That is not accurate enough to use as the starting location, so it was not filled. Check that location services are on and try again from a place with a clearer view, or type the starting location manually.`
              : 'Your device did not report how accurate your location is, so it was not used. Press the button again, or type the starting location manually.',
          )
        }
        gpsWatch.current = navigator.geolocation.watchPosition(
          (better) => {
            if (gpsRequest.current !== requestId) {
              stopGpsWatch()
              return
            }
            if (settled) return
            const betterAccuracy = fixAccuracy(better)
            if (betterAccuracy > 0 && betterAccuracy < fixAccuracy(best)) best = better
            if (betterAccuracy > 0 && betterAccuracy <= MAX_USABLE_ACCURACY_METRES) {
              settled = true
              stopGpsWatch()
              commit(better)
            }
          },
          () => stopWithCoarseMessage(),
          { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
        )
        gpsRefineTimer.current = window.setTimeout(stopWithCoarseMessage, 12000)
      },
      (error) => {
        if (gpsRequest.current !== requestId) return
        window.clearTimeout(watchdog)
        stopGpsWatch()
        const messages = {
          1: 'Location permission was denied. Allow location for this site in your browser settings, or type the starting location manually.',
          2: 'Your device could not determine a location right now. Check that location services are switched on, or type the starting location manually.',
          3: 'Getting your location took too long. Try again from a spot with a clearer sky view, or type the starting location manually.',
        }
        // No old GPS location is kept or shown after a failed request. Text the
        // user typed manually stays in the field.
        setGpsFix(null)
        setStart((current) =>
          current.source === 'manual'
            ? { ...current, place: null }
            : { text: '', place: null, source: null },
        )
        setGpsStatus(error.code === 1 ? 'denied' : 'error')
        setGpsError(
          messages[error.code] ??
            'We could not get your location. Please type the starting location manually.',
        )
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    )
  }

  /* ---------------- continue ---------------- */

  function validate() {
    const stopErrors = {}
    const metaErrors = {}
    stops.forEach((stop, index) => {
      if (!stop.text.trim()) stopErrors[stop.id] = `Destination ${index + 1} is required.`
      // Priority is optional: None, High, Medium and Low are all valid.
      const priorityOk =
        stop.priority === null ||
        stop.priority === undefined ||
        stop.priority === '' ||
        PRIORITY_VALUES.includes(stop.priority)
      const durationOk = DELIVERY_DURATIONS.includes(Number(stop.deliveryMinutes))
      if (!priorityOk) {
        metaErrors[stop.id] = `Destination ${index + 1}: choose High, Medium, Low or None priority.`
      } else if (!durationOk) {
        metaErrors[stop.id] = `Destination ${index + 1}: choose a valid delivery duration.`
      }
    })

    const nameError = driver.name.trim() ? '' : 'Delivery person name is required.'
    const startError = start.text.trim() ? '' : 'Starting location is required.'
    // Vehicle and fuel details are optional. Only entered values are checked.
    const vehicleError = optionalVehicleProblem(vehicle)
    const hasFieldError = Boolean(
      nameError ||
        startError ||
        Object.keys(stopErrors).length ||
        Object.keys(metaErrors).length ||
        vehicleError,
    )
    const formError =
      stops.length === 0
        ? 'Add at least one destination before continuing.'
        : hasFieldError
          ? 'Please complete the highlighted fields before continuing.'
          : ''

    const nextErrors = {
      name: nameError,
      start: startError,
      stops: stopErrors,
      meta: metaErrors,
      vehicle: vehicleError,
      form: formError,
    }

    setErrors(nextErrors)

    if (nameError) {
      revealError('#driver-name')
      return false
    }
    if (startError) {
      revealError('#start-input')
      return false
    }
    if (stops.length === 0) {
      revealError('.planner__add')
      return false
    }
    const firstMissing = stops.find((stop) => stopErrors[stop.id])
    if (firstMissing) {
      revealError(`#${firstMissing.id}-input`)
      return false
    }
    const firstBadMeta = stops.find((stop) => metaErrors[stop.id])
    if (firstBadMeta) {
      const priorityOk =
        firstBadMeta.priority === null ||
        firstBadMeta.priority === undefined ||
        firstBadMeta.priority === '' ||
        PRIORITY_VALUES.includes(firstBadMeta.priority)
      revealError(
        priorityOk
          ? `#${firstBadMeta.id}-duration button`
          : `#${firstBadMeta.id}-priority button`,
      )
      return false
    }
    if (vehicleError) {
      revealError('.mode-picker__error')
      return false
    }
    if (formError) {
      revealError('.planner__add')
      return false
    }
    return true
  }

  async function handleContinue(event) {
    event.preventDefault()
    if (submittingRef.current || busy) return
    if (!validate()) return

    submittingRef.current = true
    setBusy(true)
    setProgress('Checking your locations…')
    setErrors((current) => ({ ...current, form: '' }))

    try {
      let startPlace = start.place
      if (!startPlace) {
        setProgress(`Looking up “${start.text.trim()}”…`)
        startPlace = await resolvePlace(start.text, 'start')
        setStart((current) => ({ ...current, place: startPlace, source: 'manual' }))
      }

      let stopEntries = []
      for (let index = 0; index < stops.length; index += 1) {
        const stop = stops[index]
        if (stop.place) {
          stopEntries.push({ stop, place: stop.place })
          continue
        }
        setProgress(
          `Looking up “${stop.text.trim()}” (${index + 2} of ${stops.length + 1})…`,
        )
        const place = await resolvePlace(stop.text, stop.id)
        stopEntries.push({ stop, place })
        setStops((current) =>
          current.map((item) => (item.id === stop.id ? { ...item, place } : item)),
        )
      }

      // Keep the original typed order. The optimizer only proposes a new order;
      // both orders are then measured on the real road network.
      const originalEntries = [...stopEntries]
      const startPoint = { lat: startPlace.lat, lon: startPlace.lon }
      const originalOrder = originalEntries.map((entry) => entry.stop.id)
      let proposedEntries = originalEntries
      let optimizerAvailable = false

      if (originalEntries.length > 1) {
        setProgress('Finding the best delivery order…')
        try {
          const optimized = await optimizeRouteRequest(token, {
            start: startPoint,
            stops: originalEntries.map((entry) => ({
              id: entry.stop.id,
              lat: entry.place.lat,
              lon: entry.place.lon,
              priority: entry.stop.priority ?? null,
              deliveryMinutes: Number(entry.stop.deliveryMinutes),
            })),
            vehicle,
          })
          if (Array.isArray(optimized?.order) && optimized.order.length === originalEntries.length) {
            const byId = new Map(originalEntries.map((entry) => [entry.stop.id, entry]))
            const reordered = optimized.order.map((id) => byId.get(id))
            if (reordered.length === originalEntries.length && reordered.every(Boolean)) {
              proposedEntries = reordered
              optimizerAvailable = true
            }
          }
        } catch {
          // Keep the typed order when the optimizer is unavailable.
        }
      }

      const deliverySeconds = originalEntries.reduce(
        (sum, entry) => sum + (Number(entry.stop.deliveryMinutes) || 0) * 60,
        0,
      )
      const routeFor = (entries) =>
        routeRequest(
          token,
          [
            startPoint,
            ...entries.map((entry) => ({ lat: entry.place.lat, lon: entry.place.lon })),
          ],
          vehicle.mode,
        )

      let route
      let comparison = null
      let finalEntries = originalEntries

      if (optimizerAvailable) {
        setProgress('Calculating original and optimized road routes…')
        const originalRoute = await routeFor(originalEntries)
        const proposedOrder = proposedEntries.map((entry) => entry.stop.id)
        const orderChanged = proposedOrder.some((id, index) => id !== originalOrder[index])
        // When the order is still the best, one road route is reused for both sides.
        const optimizedRoute = orderChanged ? await routeFor(proposedEntries) : originalRoute
        const result = buildRouteComparison({
          originalRoute,
          optimizedRoute,
          originalOrder,
          proposedOrder,
          deliverySeconds,
        })
        comparison = result.comparison
        finalEntries = result.useOptimized ? proposedEntries : originalEntries
        route = result.useOptimized ? optimizedRoute : originalRoute
      } else {
        setProgress(
          `Calculating the ${modeDetails(vehicle.mode).label.toLowerCase()} road route…`,
        )
        route = await routeFor(originalEntries)
        if (originalEntries.length === 1) {
          comparison = buildRouteComparison({
            originalRoute: route,
            optimizedRoute: route,
            originalOrder,
            proposedOrder: originalOrder,
            deliverySeconds,
          }).comparison
        }
      }

      const plan = {
        route,
        comparison,
        points: [
          {
            key: 'start',
            kind: 'start',
            order: 0,
            // `name` is what the user asked for; `label` is the exact place the
            // geocoder resolved, kept for the map tooltip and stop details.
            name: start.text.trim(),
            label: startPlace.label,
            lat: startPlace.lat,
            lon: startPlace.lon,
          },
          ...finalEntries.map((entry, index) => ({
            key: entry.stop.id,
            kind: 'stop',
            order: index + 1,
            name: entry.stop.text.trim(),
            label: entry.place.label,
            lat: entry.place.lat,
            lon: entry.place.lon,
            // Delivery constraints passed to the optimizer and route screen.
            priority: entry.stop.priority,
            deliveryMinutes: Number(entry.stop.deliveryMinutes),
          })),
        ],
        driver: { name: driver.name.trim(), contact: driver.contact.trim() },
        vehicle,
        area: AREA_NAME,
        savedAt: Date.now(),
      }

      saveRoutePlan(plan)
      navigate('/planner/route', { state: plan })
    } catch (error) {
      if (error instanceof PlaceChoiceNeeded) {
        setErrors((current) => ({
          ...current,
          form: 'We found more than one matching place. Choose the right one under the highlighted location field, then press Continue again.',
        }))
        revealError(error.field === 'start' ? '#start-input' : `#${error.field}-input`)
        setBusy(false)
        setProgress('')
        return
      }
      if (error instanceof FieldLookupError) {
        if (error.field === 'start') setFieldError('start', error.message)
        else setFieldError('stops', error.message, error.field)
        revealError(error.field === 'start' ? '#start-input' : `#${error.field}-input`)
      } else {
        setErrors((current) => ({
          ...current,
          form:
            error instanceof ApiError
              ? error.message
              : 'We could not calculate the route right now. Please try again.',
        }))
        revealError('.planner__form-error')
      }
      setBusy(false)
      setProgress('')
    } finally {
      submittingRef.current = false
    }
  }

  const stopNames = stops.map((stop) => stop.text.trim())
  const filledStops = stopNames.filter(Boolean)

  return (
    <AppShell active="planner">
      <div className="planner">
        <header className="planner__intro">
          <div className="planner__intro-row">
            <span className="planner__intro-art" aria-hidden="true">
              <svg viewBox="0 0 96 52" fill="none">
                <path
                  d="M14 44c8-15 20-22 34-18 12 3 12 12 24 8 6-2 10-7 12-12"
                  stroke="#f0a12b"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeDasharray="2 6"
                />
                <path d="M14 6c-6 0-10 4.8-10 10.5C4 23.5 14 34 14 34s10-10.5 10-17.5C24 10.8 20 6 14 6Z" fill="#f28c18" stroke="#fff7e6" strokeWidth="1.6" />
                <circle cx="14" cy="16.5" r="3.6" fill="#fff7e6" />
                <path d="M60 4c-6 0-10 4.8-10 10.5C50 21.5 60 32 60 32s10-10.5 10-17.5C70 8.8 66 4 60 4Z" fill="#f28c18" stroke="#fff7e6" strokeWidth="1.6" />
                <circle cx="60" cy="14.5" r="3.6" fill="#fff7e6" />
                <path d="M84 20c-4.4 0-7.5 3.5-7.5 7.7 0 5.1 7.5 12.8 7.5 12.8s7.5-7.7 7.5-12.8c0-4.2-3.1-7.7-7.5-7.7Z" fill="#e87516" stroke="#fff7e6" strokeWidth="1.4" />
                <circle cx="84" cy="27.5" r="2.7" fill="#fff7e6" />
              </svg>
            </span>
            <div className="planner__intro-copy">
              <h1 className="planner__heading">Build Your Route</h1>
              <p className="planner__lede">
                Plan your delivery route smartly and reach all destinations efficiently!
              </p>
            </div>
            <label className="planner__voice-lang">
              <span>Voice language</span>
              <select
                value={voiceLang}
                onChange={(event) => setVoiceLang(event.target.value)}
                aria-label="Voice input language"
              >
                <option value="en-IN">English</option>
                <option value="kn-IN">ಕನ್ನಡ (Kannada)</option>
                <option value="hi-IN">हिंदी (Hindi)</option>
              </select>
            </label>
          </div>
        </header>

        <div className="planner__grid">
          <form className="planner__card" onSubmit={handleContinue} noValidate>
            <section className="planner__driver" aria-labelledby="driver-title">
              <div className="planner__driver-avatar" aria-hidden="true">
                <DriverAvatar />
              </div>
              <div className="planner__driver-main">
                <h2 className="planner__driver-title" id="driver-title">
                  Delivery Person
                </h2>
                <div className="planner__driver-fields">
                  <label className="planner__mini-field">
                    <span className="planner__mini-label">Name</span>
                    <span className="planner__mini-control">
                      <UserIcon />
                      <input
                        id="driver-name"
                        className={`planner__mini-input${errors.name ? ' planner__mini-input--error' : ''}`}
                        type="text"
                        value={driver.name}
                        placeholder="Driver name"
                        autoComplete="name"
                        onChange={(event) => {
                          setDriver((current) => ({ ...current, name: event.target.value }))
                          clearFieldError('name')
                        }}
                      />
                    </span>
                  </label>
                  <label className="planner__mini-field">
                    <span className="planner__mini-label">Contact</span>
                    <span className="planner__mini-control">
                      <PhoneIcon />
                      <input
                        className="planner__mini-input"
                        type="tel"
                        value={driver.contact}
                        placeholder="Phone number"
                        autoComplete="tel"
                        onChange={(event) =>
                          setDriver((current) => ({ ...current, contact: event.target.value }))
                        }
                      />
                    </span>
                  </label>
                </div>
                {errors.name && (
                  <p className="planner__mini-error" role="alert">
                    {errors.name}
                  </p>
                )}
              </div>
            </section>

            <TravelModePicker
              value={vehicle}
              onChange={(patch) => {
                setVehicle((current) => normaliseVehicle({ ...current, ...patch }))
                setErrors((current) =>
                  current.vehicle ? { ...current, vehicle: '' } : current,
                )
              }}
              error={errors.vehicle}
            />

            <section className="planner__start-location" aria-label="Starting location">
              <LocationField
                id="start-input"
                label={
                  <span className="planner__field-label">
                    <PinIcon /> Starting Location <span className="planner__req">*</span>
                  </span>
                }
                value={start.text}
                place={start.place}
                error={errors.start}
                icon={<PinIcon />}
                tone="start"
                placeholder="Search starting location"
                onChange={updateStart}
                onSearch={searchCandidates}
                onSelect={(place) => pickSuggestion('start', place)}
                onSubmit={() => searchField('start')}
                busy={lookupBusy === 'start'}
                hint="Type a locality or address, or press the microphone to speak."
                matchOptions={choices?.fieldId === 'start' ? choices.options : null}
                onChooseOption={chooseCandidate}
                voiceListening={voice.listeningTarget === 'start'}
                onVoiceToggle={() => voice.toggle('start')}
                voiceInterim={voice.listeningTarget === 'start' ? voice.interim : ''}
                voiceError={voice.error?.target === 'start' ? voice.error.message : ''}
                voiceName="starting location"
              />

              <div className="planner__gps-row">
                <button
                  type="button"
                  className="planner__gps"
                  onClick={useMyLocation}
                  disabled={gpsStatus === 'locating' || gpsStatus === 'refining' || busy}
                >
                  {gpsStatus === 'locating' || gpsStatus === 'refining' ? (
                    <span className="planner__gps-spinner" aria-hidden="true" />
                  ) : (
                    <CrosshairIcon />
                  )}
                  {gpsStatus === 'locating'
                    ? 'Finding you…'
                    : gpsStatus === 'refining'
                      ? 'Sharpening the fix…'
                      : 'Use my current location'}
                </button>
                <span
                  className={`planner__gps-note${
                    gpsStatus !== 'ready'
                      ? ''
                      : gpsFix?.accuracy > 100
                        ? ' planner__gps-note--warn'
                        : ' planner__gps-note--ready'
                  }`}
                >
                  {gpsStatus === 'locating'
                    ? 'Asking your device for a brand-new fix — no cached or saved address is used…'
                    : gpsStatus === 'refining'
                      ? 'A coarse fix arrived. Improving it from GPS before naming the place…'
                      : gpsStatus === 'ready' && gpsFix
                        ? gpsFix.accuracy > 100
                          ? `Fresh device fix, but only accurate to about ±${gpsFix.accuracy} m at ${gpsFix.lat.toFixed(5)}, ${gpsFix.lon.toFixed(5)} — check the location before continuing, or press the button again to retry.`
                          : `Fresh device fix, accurate to about ±${gpsFix.accuracy} m at ${gpsFix.lat.toFixed(5)}, ${gpsFix.lon.toFixed(5)}.`
                        : gpsStatus === 'denied' || gpsStatus === 'error'
                          ? 'You can type the starting location manually.'
                          : 'Uses a fresh device fix, named with OpenStreetMap.'}
                </span>
              </div>

              {gpsError && (
                <p className="planner__gps-error" role="alert">
                  <AlertIcon />
                  {gpsError}
                </p>
              )}
            </section>

            <section className="planner__stops" aria-labelledby="stops-title">
              <header className="planner__section-head">
                <div className="planner__section-title-wrap">
                  <span className="planner__section-icon" aria-hidden="true">
                    <FlagIcon />
                  </span>
                  <h2 className="planner__section-title" id="stops-title">
                    Destinations
                  </h2>
                </div>
                <button
                  type="button"
                  className="planner__add"
                  onClick={addStop}
                  ref={addButtonRef}
                >
                  <PlusIcon />
                  Add Destination
                </button>
              </header>

              <div className="dest-list">
                {stops.map((stop, index) => (
                  <div className="dest-row" key={stop.id}>
                    <div className="dest-row__main">
                      <span className="dest-row__num" aria-hidden="true">
                        {index + 1}
                      </span>

                      <div className="dest-row__field">
                        <LocationField
                          id={`${stop.id}-input`}
                          label={
                            <span className="planner__field-label">
                              Destination {index + 1} <span className="planner__req">*</span>
                            </span>
                          }
                          value={stop.text}
                          place={stop.place}
                          error={stopError(stop.id)}
                          icon={<PinIcon />}
                          placeholder="Search destination"
                          onChange={(text) => updateStop(stop.id, text)}
                          onSearch={searchCandidates}
                          onSelect={(place) => pickSuggestion(stop.id, place)}
                          onSubmit={() => searchField(stop.id)}
                          busy={lookupBusy === stop.id}
                          hint="Type a locality or address, or press the microphone to speak."
                          matchOptions={choices?.fieldId === stop.id ? choices.options : null}
                          onChooseOption={chooseCandidate}
                          voiceListening={voice.listeningTarget === stop.id}
                          onVoiceToggle={() => voice.toggle(stop.id)}
                          voiceInterim={voice.listeningTarget === stop.id ? voice.interim : ''}
                          voiceError={voice.error?.target === stop.id ? voice.error.message : ''}
                          voiceName={`destination ${index + 1}`}
                        />
                      </div>

                      <button
                        type="button"
                        className="dest-row__remove"
                        onClick={() => removeStop(stop.id)}
                        title="Remove destination"
                        aria-label={`Remove destination ${index + 1}`}
                      >
                        <TrashIcon />
                      </button>
                    </div>

                    <div className="dest-row__meta">
                      <div className="stop-meta__field">
                        <span className="stop-meta__label">Priority (optional)</span>
                        <PriorityPicker
                          id={`${stop.id}-priority`}
                          value={stop.priority}
                          onChange={(priority) => updateStopMeta(stop.id, { priority })}
                          label={`Priority for destination ${index + 1}`}
                        />
                      </div>
                      <div className="stop-meta__field">
                        <span className="stop-meta__label">Delivery Duration</span>
                        <DurationStepper
                          id={`${stop.id}-duration`}
                          value={stop.deliveryMinutes}
                          onChange={(deliveryMinutes) =>
                            updateStopMeta(stop.id, { deliveryMinutes })
                          }
                          label={`Delivery duration for destination ${index + 1}`}
                        />
                      </div>
                    </div>

                    {errors.meta?.[stop.id] && (
                      <p className="stop-meta__error" role="alert">
                        {errors.meta[stop.id]}
                      </p>
                    )}
                  </div>
                ))}

                {stops.length === 0 && (
                  <p className="planner__empty">
                    No destinations yet. Add your first stop to build the route.
                  </p>
                )}
              </div>
            </section>

            {errors.form && (
              <p className="planner__form-error" role="alert" tabIndex={-1}>
                <AlertIcon />
                {errors.form}
              </p>
            )}

            <footer className="planner__footer">
              {busy && progress && (
                <p className="planner__progress" role="status">
                  <span className="planner__btn-spinner" aria-hidden="true" />
                  {progress}
                </p>
              )}
              <div className="planner__footer-meta">
                <p className="planner__footer-line">
                  <RoadIcon />
                  {filledStops.length
                    ? `${filledStops.length + 1} points · road route calculated after Continue`
                    : 'Add a start and at least one stop'}
                </p>
                <p className="planner__footer-note">
                  <ClockIcon />
                  Travel time is a free-flow estimate — not live traffic.
                </p>
              </div>

              <div className="planner__footer-actions">
                <button type="button" className="planner__ghost" onClick={resetAll} disabled={busy}>
                  Clear
                </button>
                <button
                  type="submit"
                  className="planner__continue"
                  disabled={busy}
                  aria-busy={busy}
                >
                  {busy ? (
                    <>
                      <span className="planner__btn-spinner" aria-hidden="true" />
                      Building route…
                    </>
                  ) : (
                    <>
                      Continue to Optimize Route
                      <ArrowIcon />
                    </>
                  )}
                </button>
              </div>
            </footer>
          </form>

          <div className="planner__preview">
            <div className="planner__preview-copy">
              <p className="planner__preview-kicker">Smart delivery planning</p>
              <h2 className="planner__preview-title">
                Smarter Routes,
                <br />
                <span>Happier Deliveries!</span>
              </h2>
            </div>

            <JourneyIllustration />

            <ul className="planner__facts">
              <li>
                <span className="planner__fact-icon" aria-hidden="true">
                  <CheckIcon />
                </span>
                Real OpenStreetMap places, never guessed coordinates.
              </li>
              <li>
                <span className="planner__fact-icon" aria-hidden="true">
                  <CheckIcon />
                </span>
                The map opens on its own screen after Continue.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
