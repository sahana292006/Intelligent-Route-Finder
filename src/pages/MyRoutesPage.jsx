import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AppShell from '../components/layout/AppShell'
import Alert from '../components/ui/Alert'
import {
  ArrowIcon,
  ClockIcon,
  FuelIcon,
  PinIcon,
  RoadIcon,
  StackIcon,
} from '../components/icons'
import { ApiError } from '../api/client'
import { deleteJourneyRequest, getJourneyRequest, listJourneysRequest } from '../api/journeys'
import { useAuth } from '../context/AuthContext'
import { saveRoutePlan } from '../utils/routePlan'
import { formatMoney } from '../utils/vehicle'
import './MyRoutesPage.css'

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  const kilometres = meters / 1000
  return `${kilometres.toFixed(kilometres < 10 ? 1 : 0)} km`
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

function formatDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function MyRoutesPage() {
  const { token } = useAuth()
  const navigate = useNavigate()

  const [journeys, setJourneys] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openingId, setOpeningId] = useState(null)
  const [openError, setOpenError] = useState('')
  const [confirmId, setConfirmId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)

  useEffect(() => {
    let cancelled = false
    listJourneysRequest(token)
      .then((rows) => {
        if (!cancelled) setJourneys(rows)
      })
      .catch((failure) => {
        if (!cancelled) {
          setError(
            failure instanceof ApiError
              ? failure.message
              : 'Your saved journeys could not be loaded. Please try again.',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  /** Opens a saved route on the existing route screen, exactly as it was saved. */
  async function openJourney(journey) {
    setOpeningId(journey.id)
    setOpenError('')
    try {
      const detail = await getJourneyRequest(token, journey.id)
      const plan = { ...detail.plan, journeyId: detail.summary.id }
      saveRoutePlan(plan)
      navigate('/planner/route', { state: plan })
    } catch (failure) {
      setOpenError(
        failure instanceof ApiError
          ? failure.message
          : 'This journey could not be opened. Please try again.',
      )
      setOpeningId(null)
    }
  }

  async function removeJourney(journey) {
    setDeletingId(journey.id)
    setError('')
    try {
      await deleteJourneyRequest(token, journey.id)
      setJourneys((current) => current.filter((item) => item.id !== journey.id))
      setConfirmId(null)
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : 'This journey could not be deleted. Please try again.',
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <AppShell active="routes">
      <div className="routes">
        <header className="routes__intro">
          <div>
            <p className="routes__eyebrow">Journey history</p>
            <h1 className="routes__title">My routes</h1>
            <p className="routes__lede">
              Every journey you planned is saved here. Open one to see its map again, or
              delete the ones you no longer need.
            </p>
          </div>
          <Link className="routes__new" to="/planner">
            Plan new journey
            <ArrowIcon />
          </Link>
        </header>

        {error && (
          <div className="routes__alert">
            <Alert tone="error">{error}</Alert>
          </div>
        )}
        {openError && (
          <div className="routes__alert">
            <Alert tone="error">{openError}</Alert>
          </div>
        )}

        {loading ? (
          <div className="routes__state" role="status">
            <span className="routes__spinner" aria-hidden="true" />
            Loading your journeys…
          </div>
        ) : journeys.length === 0 ? (
          <section className="routes__empty">
            <span className="routes__empty-icon" aria-hidden="true">
              <StackIcon />
            </span>
            <h2 className="routes__empty-title">No saved journeys yet</h2>
            <p className="routes__empty-text">
              Plan a journey and it will appear here with its date, stops, distance, time
              and fuel estimate.
            </p>
            <Link className="routes__new" to="/planner">
              Plan your first journey
              <ArrowIcon />
            </Link>
          </section>
        ) : (
          <ul className="routes__list">
            {journeys.map((journey) => (
              <li className="route-card" key={journey.id}>
                <div className="route-card__head">
                  <div className="route-card__titles">
                    <p className="route-card__date">{formatDate(journey.createdAt)}</p>
                    <h2 className="route-card__title">{journey.title}</h2>
                  </div>
                  <span className={`route-card__mode route-card__mode--${journey.mode}`}>
                    {journey.modeLabel}
                    {journey.fuelLabel ? ` · ${journey.fuelLabel}` : ' · no fuel'}
                  </span>
                </div>

                <div className="route-card__places">
                  <p className="route-card__place">
                    <span className="route-card__dot route-card__dot--start" aria-hidden="true" />
                    <span className="route-card__place-label">From</span>
                    <span className="route-card__place-name">{journey.startName}</span>
                  </p>
                  <p className="route-card__place">
                    <span className="route-card__dot" aria-hidden="true" />
                    <span className="route-card__place-label">
                      {journey.stopCount === 1 ? 'To' : `To (${journey.stopCount} stops)`}
                    </span>
                    <span className="route-card__place-name">
                      {journey.destinations || 'Destinations not recorded'}
                    </span>
                  </p>
                </div>

                <dl className="route-card__stats">
                  <div>
                    <dt>
                      <RoadIcon />
                      Distance
                    </dt>
                    <dd>{formatDistance(journey.distanceMeters)}</dd>
                  </div>
                  <div>
                    <dt>
                      <ClockIcon />
                      Estimated time
                    </dt>
                    <dd>{formatDuration(journey.durationSeconds)}</dd>
                  </div>
                  <div>
                    <dt>
                      <FuelIcon />
                      Estimated fuel cost
                    </dt>
                    <dd>
                      {journey.energyCost === null || journey.energyCost === undefined
                        ? 'Not calculated'
                        : formatMoney(journey.energyCost)}
                    </dd>
                  </div>
                </dl>

                <div className="route-card__actions">
                  <button
                    type="button"
                    className="route-card__open"
                    onClick={() => openJourney(journey)}
                    disabled={openingId !== null || deletingId !== null}
                  >
                    {openingId === journey.id ? (
                      <>
                        <span className="routes__spinner" aria-hidden="true" />
                        Opening…
                      </>
                    ) : (
                      <>
                        <PinIcon />
                        View route
                      </>
                    )}
                  </button>

                  {confirmId === journey.id ? (
                    <span className="route-card__confirm">
                      <span>Delete this journey?</span>
                      <button
                        type="button"
                        className="route-card__delete"
                        onClick={() => removeJourney(journey)}
                        disabled={deletingId === journey.id}
                      >
                        {deletingId === journey.id ? 'Deleting…' : 'Yes, delete'}
                      </button>
                      <button
                        type="button"
                        className="route-card__cancel"
                        onClick={() => setConfirmId(null)}
                        disabled={deletingId === journey.id}
                      >
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="route-card__cancel"
                      onClick={() => setConfirmId(journey.id)}
                      disabled={openingId !== null || deletingId !== null}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  )
}
