import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/layout/AppShell'
import Alert from '../components/ui/Alert'
import { useAuth } from '../context/AuthContext'
import { readRoutePlan } from '../utils/routePlan'
import { ApiError } from '../api/client'
import { listJourneysRequest } from '../api/journeys'
import { formatMoney } from '../utils/vehicle'
import {
  ArrowIcon,
  ClockIcon,
  FuelIcon,
  PinIcon,
  RoadIcon,
  StackIcon,
  UserIcon,
} from '../components/icons'
import './DashboardPage.css'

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

export default function DashboardPage() {
  const { user, token } = useAuth()
  const plan = useMemo(() => readRoutePlan(), [])

  const [journeys, setJourneys] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setJourneys(await listJourneysRequest(token))
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : 'Your journey history could not be loaded. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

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
              : 'Your journey history could not be loaded. Please try again.',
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

  const stats = useMemo(() => {
    const totalDistance = journeys.reduce(
      (sum, journey) => sum + (Number(journey.distanceMeters) || 0),
      0,
    )
    const totalCost = journeys.reduce(
      (sum, journey) => sum + (Number(journey.energyCost) || 0),
      0,
    )
    const fuelJourneys = journeys.filter(
      (journey) => journey.energyCost !== null && journey.energyCost !== undefined,
    ).length
    return { totalDistance, totalCost, fuelJourneys }
  }, [journeys])

  const recent = journeys.slice(0, 3)

  const fullName = user?.fullName?.trim() ?? ''
  const firstName = fullName.split(' ')[0] || 'traveller'
  const initial = (fullName[0] || user?.email?.[0] || 'T').toUpperCase()

  return (
    <AppShell active="dashboard">
      <div className="dash">
        <section className="dash-hero" aria-labelledby="dash-hero-title">
          <img
            className="dash-hero__art"
            src="/assets/hero-city-scene.jpg"
            width="1248"
            height="832"
            alt="Delivery rider on an orange scooter carrying a yellow delivery box."
            decoding="async"
          />

          <div className="dash-hero__copy">
            <h1 className="dash-hero__title" id="dash-hero-title">
              <span className="dash-hero__pin" aria-hidden="true">
                <PinIcon />
              </span>
              Plan Your <span className="dash-hero__accent">Journey</span>
            </h1>
            <p className="dash-hero__sub">
              Plan deliveries across multiple locations with ease.
            </p>
            <p className="dash-hero__hello">
              Welcome back, {firstName}. Ready for your next run?
            </p>

            <div className="dash-hero__actions">
              <Link className="dash-hero__cta" to="/planner">
                Plan New Journey
                <ArrowIcon />
              </Link>
              {plan && (
                <Link className="dash-hero__ghost" to="/planner/route">
                  Open last route
                </Link>
              )}
            </div>
          </div>
        </section>

        <section className="dash-stats" aria-label="Your journey statistics">
          <article className="dash-stat">
            <span className="dash-stat__icon" aria-hidden="true">
              <StackIcon />
            </span>
            <p className="dash-stat__label">Total journeys planned</p>
            <p className="dash-stat__value">
              {loading ? '…' : journeys.length}
            </p>
            <p className="dash-stat__note">
              {loading ? 'Loading your history' : 'Saved on this account'}
            </p>
          </article>

          <article className="dash-stat">
            <span className="dash-stat__icon" aria-hidden="true">
              <RoadIcon />
            </span>
            <p className="dash-stat__label">Total distance covered</p>
            <p className="dash-stat__value">
              {loading ? '…' : formatDistance(stats.totalDistance)}
            </p>
            <p className="dash-stat__note">Across all saved journeys</p>
          </article>

          <article className="dash-stat">
            <span className="dash-stat__icon" aria-hidden="true">
              <FuelIcon />
            </span>
            <p className="dash-stat__label">Estimated fuel / energy cost</p>
            <p className="dash-stat__value">
              {loading ? '…' : stats.fuelJourneys ? formatMoney(stats.totalCost) : '—'}
            </p>
            <p className="dash-stat__note">
              {loading
                ? 'Adding up your journeys'
                : stats.fuelJourneys
                  ? `Estimate from ${stats.fuelJourneys} motorised journey${
                      stats.fuelJourneys === 1 ? '' : 's'
                    }`
                  : 'No motorised journeys saved yet'}
            </p>
          </article>
        </section>

        {error && (
          <div className="dash-alert">
            <Alert tone="error">{error}</Alert>
            <button type="button" className="dash-retry" onClick={load}>
              Try again
            </button>
          </div>
        )}

        <div className="dash-grid">
          <section className="dash-card" aria-labelledby="dash-latest-title">
            <header className="dash-card__head">
              <span className="dash-card__badge dash-card__badge--soft" aria-hidden="true">
                <StackIcon />
              </span>
              <h2 className="dash-card__title" id="dash-latest-title">
                Recent journeys
              </h2>
              {journeys.length > 0 && (
                <Link className="dash-card__pill dash-card__pill--soft" to="/routes">
                  View all
                </Link>
              )}
            </header>

            {loading ? (
              <div className="dash-empty">
                <span className="dash-empty__pin" aria-hidden="true">
                  <span className="dash-spinner" />
                </span>
                <p className="dash-empty__title">Loading your journeys</p>
                <p className="dash-empty__text">
                  Reading your saved routes from your account.
                </p>
              </div>
            ) : recent.length === 0 ? (
              <div className="dash-empty">
                <span className="dash-empty__pin" aria-hidden="true">
                  <PinIcon />
                </span>
                <p className="dash-empty__title">No journeys yet</p>
                <p className="dash-empty__text">
                  Add a starting point and destinations. Your finished journeys will appear
                  here.
                </p>
                <Link className="dash-card__cta" to="/planner">
                  Plan your first journey
                  <ArrowIcon />
                </Link>
              </div>
            ) : (
              <>
                <ul className="dash-recent">
                  {recent.map((journey) => (
                    <li className="dash-recent__item" key={journey.id}>
                      <div className="dash-recent__copy">
                        <p className="dash-recent__date">{formatDate(journey.createdAt)}</p>
                        <p className="dash-recent__title">{journey.title}</p>
                        <p className="dash-recent__places">
                          {journey.startName}
                          {journey.destinations ? ` → ${journey.destinations}` : ''}
                        </p>
                      </div>
                      <div className="dash-recent__meta">
                        <span>
                          <RoadIcon />
                          {formatDistance(journey.distanceMeters)}
                        </span>
                        <span>
                          <ClockIcon />
                          {formatDuration(journey.durationSeconds)}
                        </span>
                        <span>
                          <FuelIcon />
                          {journey.energyCost === null || journey.energyCost === undefined
                            ? 'Not calculated'
                            : formatMoney(journey.energyCost)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="dash-card__foot">
                  <p className="dash-card__note">
                    Fuel and energy costs are estimates from your own efficiency and price.
                  </p>
                  <Link className="dash-card__cta" to="/routes">
                    My routes
                    <ArrowIcon />
                  </Link>
                </div>
              </>
            )}
          </section>

          <section className="dash-card" aria-labelledby="dash-profile-title">
            <header className="dash-card__head">
              <span className="dash-card__badge dash-card__badge--soft" aria-hidden="true">
                <UserIcon />
              </span>
              <h2 className="dash-card__title" id="dash-profile-title">
                Your profile
              </h2>
            </header>

            <div className="dash-profile">
              <span className="dash-profile__avatar" aria-hidden="true">
                {initial}
              </span>
              <div className="dash-profile__copy">
                <p className="dash-profile__name">{fullName || 'Your profile'}</p>
                <p className="dash-profile__meta">{user?.email}</p>
                <p className="dash-profile__meta">
                  {user?.phone ? user.phone : 'No phone number saved yet'}
                </p>
              </div>
            </div>

            <Link className="dash-card__cta dash-card__cta--ghost" to="/profile">
              Edit profile
              <ArrowIcon />
            </Link>
          </section>
        </div>
      </div>
    </AppShell>
  )
}
