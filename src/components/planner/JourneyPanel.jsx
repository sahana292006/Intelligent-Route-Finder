import {
  AlertIcon,
  CheckIcon,
  FlagIcon,
  PlayIcon,
  StopIcon,
} from '../icons'
import './JourneyPanel.css'

const STATUS_LABELS = {
  idle: 'Not started',
  starting: 'Getting location…',
  tracking: 'Live location',
  inaccurate: 'Weak GPS signal',
  denied: 'Location blocked',
  insecure: 'Location needs HTTPS',
  error: 'Location unavailable',
  unsupported: 'Location not supported',
}

/**
 * Start Live Journey: real device location while the delivery run is active,
 * with manual confirmation of every delivery. A missing or weak GPS signal
 * never blocks the route or the delivery confirmations.
 */
export default function JourneyPanel({
  active,
  done,
  status,
  position,
  accuracy,
  replanning,
  message,
  error,
  onStart,
  onStop,
  onDeliver,
  nextStop,
  remainingCount,
  deliveredCount,
  totalCount,
}) {
  const progress =
    totalCount > 0 ? Math.round((deliveredCount / totalCount) * 100) : 0
  const weak =
    active && status === 'inaccurate' && Number.isFinite(accuracy) && accuracy > 100

  return (
    <section className="journey" aria-labelledby="journey-title">
      <div className="journey__head">
        <div className="journey__title-wrap">
          <span className="journey__icon" aria-hidden="true">
            <PlayIcon />
          </span>
          <h2 className="journey__title" id="journey-title">
            Start Live Journey
          </h2>
        </div>
        {active && (
          <span className={`journey__status journey__status--${status}`}>
            <span className="journey__dot" aria-hidden="true" />
            {STATUS_LABELS[status] ?? 'Live location'}
          </span>
        )}
      </div>

      {!active && (
        <>
          {done ? (
            <p className="journey__done" role="status">
              <CheckIcon />
              Journey complete. All deliveries are completed.
            </p>
          ) : (
            <p className="journey__hint">
              Start navigation for turn-by-turn directions. Voice tells you left, right and
              the distance to each turn.
            </p>
          )}

          <button
            type="button"
            className="journey__start-btn"
            onClick={onStart}
          >
            <PlayIcon />
            Start journey
          </button>

          <p className="journey__note">
            This uses your device location. If location is not available, you can still
            follow the route and confirm deliveries manually.
          </p>
        </>
      )}

      {active && (
        <>
          {error && (
            <p className="journey__error" role="alert">
              <AlertIcon />
              <span>
                {error} You can still follow the route and confirm deliveries manually.
              </span>
            </p>
          )}

          {weak && !error && (
            <p className="journey__banner" role="status">
              <AlertIcon />
              <span>
                Your location is only accurate to about ±{Math.round(accuracy)} m. Move to an
                open area for a better signal. You can still confirm deliveries manually.
              </span>
            </p>
          )}

          {replanning && (
            <p className="journey__banner" role="status">
              <span className="journey__spinner" aria-hidden="true" />
              You moved away from the route. Updating the rest of the journey…
            </p>
          )}

          {message && !replanning && (
            <p className="journey__message" role="status">
              <CheckIcon />
              {message}
            </p>
          )}

          {nextStop ? (
            <div className="journey__next">
              <div className="journey__next-copy">
                <p className="journey__next-label">Current stop</p>
                <p className="journey__next-name">
                  <span className="journey__next-num">{nextStop.order}</span>
                  {nextStop.name || nextStop.label}
                </p>
                <p className="journey__remaining-count">
                  Remaining stops: {remainingCount}
                </p>
              </div>
              <button type="button" className="journey__deliver" onClick={onDeliver}>
                <CheckIcon />
                Mark delivery complete
              </button>
            </div>
          ) : (
            <p className="journey__message" role="status">
              <CheckIcon />
              All deliveries completed.
            </p>
          )}

          <div className="journey__progress-row">
            <span>Completed deliveries</span>
            <strong>
              {deliveredCount} of {totalCount}
            </strong>
          </div>
          <div
            className="journey__progress"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={progress}
            aria-label="Completed deliveries"
          >
            <span style={{ width: `${progress}%` }} />
          </div>

          {position && (
            <p className="journey__accuracy">
              <FlagIcon />
              Location accuracy: about ±{Math.max(0, Math.round(accuracy))} m
            </p>
          )}

          <button type="button" className="journey__stop-btn" onClick={onStop}>
            <StopIcon />
            Stop journey
          </button>
        </>
      )}
    </section>
  )
}
