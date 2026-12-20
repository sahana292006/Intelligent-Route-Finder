import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  CrosshairIcon,
  FlagIcon,
  PlayIcon,
  RoadIcon,
} from '../icons'
import { formatMoney } from '../../utils/vehicle'
import './JourneyPanel.css'

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  const kilometres = meters / 1000
  return `${kilometres.toFixed(kilometres < 10 ? 1 : 0)} km`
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

const STATUS_LABELS = {
  idle: 'Not started',
  starting: 'Asking for GPS…',
  tracking: 'Live GPS',
  denied: 'GPS blocked',
  error: 'GPS problem',
  unsupported: 'GPS not supported',
}

/**
 * Start, watch and finish a journey with real GPS tracking.
 */
export default function JourneyPanel({
  active,
  status,
  position,
  accuracy,
  deviation,
  threshold,
  onThresholdChange,
  onStart,
  onStop,
  onDeliver,
  nextStop,
  remainingCount,
  deliveredCount,
  replanning,
  message,
  error,
  logs,
  remainingDistance,
  remainingSeconds,
  remainingEnergy,
}) {
  const deviating =
    Number.isFinite(deviation) && Number.isFinite(threshold) && deviation > threshold
  const progress = deliveredCount + remainingCount > 0
    ? Math.round((deliveredCount / (deliveredCount + remainingCount)) * 100)
    : 0

  return (
    <section className="journey" aria-labelledby="journey-title">
      <div className="journey__head">
        <p className="map-screen__label" id="journey-title">
          Live GPS journey
        </p>
        {active && (
          <span className="journey__status">
            <span className="journey__dot" aria-hidden="true" />
            {STATUS_LABELS[status] ?? status}
          </span>
        )}
      </div>

      {!active && (
        <>
          <p className="journey__hint">
            Real GPS tracking, separate from Demo mode. Start the journey to watch your
            device position against this route. If you move away by more than your limit,
            the rest of the route is recalculated from where you are.
          </p>

          <label className="journey__threshold">
            <span>Deviation alert after</span>
            <input
              className="journey__threshold-input"
              type="number"
              min="20"
              max="1000"
              step="10"
              inputMode="numeric"
              value={threshold}
              onChange={(event) => onThresholdChange(event.target.value)}
              aria-label="Deviation distance in metres"
            />
            <span>m</span>
          </label>

          <div className="journey__start">
            <button type="button" className="journey__btn journey__btn--primary" onClick={onStart}>
              <PlayIcon />
              Start journey
            </button>
          </div>
        </>
      )}

      {active && (
        <>
          <dl className="journey__live">
            <div>
              <dt>
                <CrosshairIcon /> From the route
              </dt>
              <dd>{Number.isFinite(deviation) ? `${Math.round(deviation)} m` : '—'}</dd>
            </div>
            <div>
              <dt>GPS accuracy</dt>
              <dd>±{Math.round(accuracy)} m</dd>
            </div>
            <div>
              <dt>
                <FlagIcon /> Delivered
              </dt>
              <dd>
                {deliveredCount} / {deliveredCount + remainingCount}
              </dd>
            </div>
          </dl>

          <div
            className="journey__progress"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={progress}
            aria-label="Stops delivered"
          >
            <span style={{ width: `${progress}%` }} />
          </div>

          {replanning ? (
            <p className="journey__banner" role="status">
              <span className="journey__spinner" aria-hidden="true" />
              You have moved away from the planned route. Finding a better route…
            </p>
          ) : (
            deviating && (
              <p className="journey__banner" role="status">
                <AlertIcon />
                You are {Math.round(deviation)} m from the plan. The route will be
                recalculated if this continues.
              </p>
            )
          )}

          {message && !replanning && (
            <p className="journey__message">
              <CheckIcon />
              {message}
            </p>
          )}

          {error && (
            <p className="journey__error" role="alert">
              <AlertIcon />
              {error}
            </p>
          )}

          {nextStop ? (
            <div className="journey__next">
              <div className="journey__next-copy">
                <p className="journey__next-label">Next stop</p>
                <p className="journey__next-name">
                  <span className="journey__next-num">{deliveredCount + 1}</span>
                  {nextStop.name || nextStop.label}
                </p>
              </div>
              <button type="button" className="journey__deliver" onClick={onDeliver}>
                <CheckIcon />
                Mark delivered
              </button>
            </div>
          ) : (
            <p className="journey__message">
              <CheckIcon />
              Every stop on this route is delivered.
            </p>
          )}

          {position && (
            <dl className="journey__remaining">
              <div>
                <dt>
                  <RoadIcon /> Remaining distance
                </dt>
                <dd>{formatDistance(remainingDistance)}</dd>
              </div>
              <div>
                <dt>
                  <ClockIcon /> Remaining time
                </dt>
                <dd>{formatDuration(remainingSeconds)}</dd>
              </div>
              <div>
                <dt>Remaining cost</dt>
                <dd>
                  {remainingEnergy ? formatMoney(remainingEnergy.cost) : 'No fuel'}
                </dd>
              </div>
            </dl>
          )}

          {logs.length > 0 && (
            <ul className="journey__logs">
              {logs.map((entry) => (
                <li key={entry.id}>
                  <span className="journey__log-time">{entry.time}</span>
                  {entry.text}
                </li>
              ))}
            </ul>
          )}

          <div className="journey__footer">
            <label className="journey__threshold journey__threshold--inline">
              <span>Alert after</span>
              <input
                className="journey__threshold-input"
                type="number"
                min="20"
                max="1000"
                step="10"
                inputMode="numeric"
                value={threshold}
                onChange={(event) => onThresholdChange(event.target.value)}
                aria-label="Deviation distance in metres"
              />
              <span>m</span>
            </label>
            <button type="button" className="journey__btn" onClick={onStop}>
              End journey
            </button>
          </div>
        </>
      )}
    </section>
  )
}
