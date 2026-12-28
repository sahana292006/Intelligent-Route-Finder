import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Logo from '../components/brand/Logo'
import RouteMap from '../components/planner/RouteMap'
import { AlertIcon, ClockIcon, FuelIcon, RoadIcon } from '../components/icons'
import { readSharedRoute } from '../api/share'
import { formatConsumption, formatMoney } from '../utils/vehicle'
import './SharedRoutePage.css'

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

/** A public, read-only route. It needs no account and shows no contact details. */
export default function SharedRoutePage() {
  const { token } = useParams()
  const [route, setRoute] = useState(null)
  const [error, setError] = useState('')
  const loading = !route && !error

  useEffect(() => {
    let live = true
    readSharedRoute(token)
      .then((data) => {
        if (!live) return
        setRoute(data?.route ?? null)
      })
      .catch((failure) => {
        if (!live) return
        setError(failure?.message ?? 'This shared route could not be loaded.')
      })
    return () => {
      live = false
    }
  }, [token])

  const stops = (route?.points ?? []).filter((point) => point.kind !== 'start')
  const start = (route?.points ?? []).find((point) => point.kind === 'start')
  const geometry = (route?.geometry ?? []).map((point) => ({ lat: point.lat, lon: point.lon }))

  return (
    <div className="shared">
      <header className="shared__bar">
        <Link className="shared__brand" to="/" aria-label="Intelligent Route Finder">
          <Logo compact />
        </Link>
        <span className="shared__badge">Read-only shared route</span>
      </header>

      <main className="shared__main">
        {loading && <p className="shared__state">Loading the shared route…</p>}

        {!loading && error && (
          <div className="shared__error" role="alert">
            <AlertIcon />
            <div>
              <h1>This route is not available</h1>
              <p>{error}</p>
              <Link to="/login">Open the planner</Link>
            </div>
          </div>
        )}

        {!loading && route && (
          <>
            <div className="shared__head">
              <div>
                <p className="shared__eyebrow">{route.modeLabel}</p>
                <h1 className="shared__title">{route.title || 'Shared route'}</h1>
                <p className="shared__profile">{route.profileLabel}</p>
              </div>
              <p className="shared__privacy">
                Shared without the delivery person's name, phone number or account
                details.
              </p>
            </div>

            <div className="shared__grid">
              <div className="shared__map">
                <RouteMap
                  route={{
                    points: route.points,
                    geometry,
                    distanceMeters: route.distanceMeters,
                    durationSeconds: route.durationSeconds,
                  }}
                />
              </div>

              <aside className="shared__panel" aria-label="Shared route details">
                <dl className="shared__stats">
                  <div>
                    <dt>
                      <RoadIcon /> Total distance
                    </dt>
                    <dd>{formatDistance(route.distanceMeters)}</dd>
                  </div>
                  <div>
                    <dt>
                      <ClockIcon /> Estimated time
                    </dt>
                    <dd>{formatDuration(route.durationSeconds)}</dd>
                  </div>
                </dl>

                {route.fuelType ? (
                  <section className="shared__card" aria-labelledby="shared-energy">
                    <h2 id="shared-energy">
                      <FuelIcon /> {route.fuelLabel ?? 'Fuel'}
                    </h2>
                    <p>
                      <span>Estimated fuel or energy</span>
                      <strong>
                        {formatConsumption(route.consumption, route.consumptionUnit)}
                      </strong>
                    </p>
                    <p>
                      <span>Estimated cost</span>
                      <strong>{formatMoney(route.cost)}</strong>
                    </p>
                    <p className="shared__note">
                      Estimate from road distance, {route.efficiency}{' '}
                      {route.efficiencyUnit} and the price entered. Not measured
                      consumption.
                    </p>
                  </section>
                ) : (
                  <section className="shared__card">
                    <h2>Fuel cost</h2>
                    <p className="shared__note">
                      Not calculated. The travel mode is {route.modeLabel || 'selected at planning'}.
                    </p>
                  </section>
                )}

                <section className="shared__card" aria-labelledby="shared-stops">
                  <h2 id="shared-stops">
                    Stops in visit order ({stops.length})
                  </h2>
                  <div className="shared__start">
                    <span className="shared__start-dot" aria-hidden="true" />
                    <div>
                      <p className="shared__label">Start</p>
                      <p className="shared__value">
                        {start?.name || start?.label || 'Starting point'}
                      </p>
                    </div>
                  </div>
                  <ol className="shared__stops">
                    {stops.map((stop) => (
                      <li key={`${stop.order}-${stop.lat}-${stop.lon}`}>
                        <span className="shared__stop-num">{stop.order}</span>
                        <span>
                          <strong>{stop.name || stop.label || 'Stop'}</strong>
                          {stop.label && stop.name !== stop.label && (
                            <em>{stop.label}</em>
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>

                <p className="shared__note shared__note--footer">
                  Map data © OpenStreetMap contributors. Times are free-flow
                  estimates and do not include live traffic.
                </p>
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
