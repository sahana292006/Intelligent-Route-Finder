import {
  CheckIcon,
  FlagIcon,
  PauseIcon,
  PlayIcon,
  RoadIcon,
  StopIcon,
} from '../icons'
import './JourneyPanel.css'

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  const kilometres = meters / 1000
  return `${kilometres.toFixed(kilometres < 10 ? 1 : 0)} km`
}

const STATUS_LABELS = {
  idle: 'Ready',
  running: 'Running',
  paused: 'Paused',
  finished: 'Completed',
}

/**
 * Demo mode panel. It is separate from Live GPS journey and says so clearly.
 * The movement itself comes from useDemoJourney, which follows the real route.
 */
export default function DemoJourneyPanel({
  demo,
  stops,
  onStart,
  onPause,
  onResume,
  onStop,
}) {
  const { status, totalStops, completed, distance, total, notification, position } = demo
  const active = status !== 'idle'
  const progress = total > 0 ? Math.min(100, Math.round((distance / total) * 100)) : 0
  const remaining = Math.max(0, totalStops - completed)
  const currentNumber = completed < totalStops ? completed + 1 : null

  let currentStatus = 'Not started'
  if (status === 'running') {
    currentStatus = currentNumber
      ? `On the way to Destination ${currentNumber}`
      : 'Moving along the route'
  } else if (status === 'paused') {
    currentStatus = currentNumber ? `Paused before Destination ${currentNumber}` : 'Paused'
  } else if (status === 'finished') {
    currentStatus = 'Journey completed'
  }

  const stopState = (index) => {
    if (index < completed) return 'reached'
    if (index === completed && (status === 'running' || status === 'paused')) return 'in-progress'
    return 'pending'
  }

  return (
    <section className="demo" aria-labelledby="demo-title">
      <div className="demo__head">
        <div>
          <p className="map-screen__label" id="demo-title">
            Demo mode
          </p>
          <p className="demo__tag">
            <span className="demo__tag-dot" aria-hidden="true" />
            Simulated ride · not real GPS
          </p>
        </div>
        <span className={`demo__status demo__status--${status}`}>{STATUS_LABELS[status] ?? status}</span>
      </div>

      <p className="demo__hint">
        Watch the delivery bike follow the planned road route. Demo movement is simulated along the
        route line, not from GPS.
      </p>

      <div className="demo__controls">
        {status === 'idle' && (
          <button
            type="button"
            className="journey__btn journey__btn--primary demo__btn"
            onClick={onStart}
          >
            <PlayIcon />
            Start Demo
          </button>
        )}
        {status === 'running' && (
          <button type="button" className="journey__btn journey__btn--primary demo__btn" onClick={onPause}>
            <PauseIcon />
            Pause
          </button>
        )}
        {status === 'paused' && (
          <button type="button" className="journey__btn journey__btn--primary demo__btn" onClick={onResume}>
            <PlayIcon />
            Resume
          </button>
        )}
        {status === 'finished' && (
          <button type="button" className="journey__btn journey__btn--primary demo__btn" onClick={onStart}>
            <PlayIcon />
            Start Demo
          </button>
        )}
        {(status === 'running' || status === 'paused' || status === 'finished') && (
          <button type="button" className="journey__btn demo__btn" onClick={onStop}>
            <StopIcon />
            Stop Demo
          </button>
        )}
      </div>

      {active && (
        <>
          {notification && (
            <p className={`demo__notice${status === 'finished' ? ' demo__notice--done' : ''}`} role="status">
              <CheckIcon />
              {notification.text}
            </p>
          )}

          <dl className="demo__stats">
            <div>
              <dt>
                <FlagIcon /> Destinations completed
              </dt>
              <dd>
                {completed} / {totalStops}
              </dd>
            </div>
            <div>
              <dt>Current destination</dt>
              <dd>{currentNumber ? `Destination ${currentNumber}` : 'All reached'}</dd>
            </div>
            <div>
              <dt>Remaining destinations</dt>
              <dd>{remaining}</dd>
            </div>
            <div>
              <dt>
                <RoadIcon /> Distance travelled
              </dt>
              <dd>
                {formatDistance(distance)}
                <span className="demo__of"> of {formatDistance(total)}</span>
              </dd>
            </div>
          </dl>

          <div className="demo__progress-head">
            <span>Overall journey progress</span>
            <strong>{progress}%</strong>
          </div>
          <div
            className="demo__progress"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={progress}
            aria-label="Demo journey progress"
          >
            <span style={{ width: `${progress}%` }} />
          </div>

          <p className="demo__current">
            <span className="demo__current-label">Current delivery status</span>
            <strong>{currentStatus}</strong>
          </p>

          <ol className="demo__stops">
            {stops.map((stop, index) => {
              const state = stopState(index)
              return (
                <li key={stop.key ?? index} className={`demo__stop demo__stop--${state}`}>
                  <span className="demo__stop-num" aria-hidden="true">
                    {state === 'reached' ? <CheckIcon /> : index + 1}
                  </span>
                  <span className="demo__stop-copy">
                    <span className="demo__stop-name">Destination {index + 1}</span>
                    <span className="demo__stop-place">{stop.name || stop.label}</span>
                  </span>
                  <span className={`demo__stop-state demo__stop-state--${state}`}>
                    {state === 'reached'
                      ? 'Reached'
                      : state === 'in-progress'
                        ? 'In Progress'
                        : 'Pending'}
                  </span>
                </li>
              )
            })}
          </ol>

          {!position && status === 'running' && (
            <p className="journey__hint">Starting the demo vehicle…</p>
          )}
        </>
      )}
    </section>
  )
}
