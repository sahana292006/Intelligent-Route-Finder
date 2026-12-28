import { CheckIcon, CrosshairIcon, StopIcon, VolumeIcon, MuteIcon } from '../icons'
import { formatEta, formatNavDistance, formatNavDuration } from '../../utils/navigation'
import './NavigationHud.css'

/** Large arrow for the next maneuver. Shape shows the action, not decoration. */
function ManeuverIcon({ kind }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
    stroke: 'currentColor',
    strokeWidth: 2.1,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }
  switch (kind) {
    case 'left':
      return (
        <svg {...common}>
          <path d="M18 21v-8a4 4 0 0 0-4-4H6" />
          <path d="M10.5 4.5 6 9l4.5 4.5" />
        </svg>
      )
    case 'right':
      return (
        <svg {...common}>
          <path d="M6 21v-8a4 4 0 0 1 4-4h8" />
          <path d="M13.5 4.5 18 9l-4.5 4.5" />
        </svg>
      )
    case 'slight-left':
      return (
        <svg {...common}>
          <path d="M17 21 9.4 8.6" />
          <path d="M9.4 14.4V8.6h5.8" />
        </svg>
      )
    case 'slight-right':
      return (
        <svg {...common}>
          <path d="M7 21l7.6-12.4" />
          <path d="M14.6 14.4V8.6H8.8" />
        </svg>
      )
    case 'uturn':
      return (
        <svg {...common}>
          <path d="M7 21V10a5 5 0 0 1 10 0v8" />
          <path d="M13.4 14.6 17 18.2l3.6-3.6" />
        </svg>
      )
    case 'roundabout':
      return (
        <svg {...common}>
          <circle cx="12" cy="13.4" r="4.4" />
          <path d="M12 21v-3.2M8.2 6.4 12 3l3.8 3.4" />
        </svg>
      )
    case 'arrive':
      return (
        <svg {...common}>
          <path d="M12 21s6-5.4 6-11a6 6 0 1 0-12 0c0 5.6 6 11 6 11Z" />
          <circle cx="12" cy="10" r="2.2" />
        </svg>
      )
    case 'straight':
    default:
      return (
        <svg {...common}>
          <path d="M12 21V5" />
          <path d="M6.5 10.5 12 5l5.5 5.5" />
        </svg>
      )
  }
}

function stopLabel(stop) {
  if (!stop) return ''
  if (stop.name) return stop.name
  const parts = (stop.label ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  return parts.slice(0, 2).join(', ') || 'Stop'
}

const STATE_TEXT = {
  REQUESTING_LOCATION: 'Getting your location…',
  LOADING_ROUTE: 'Loading the navigation route…',
  REROUTING: 'You are off route. Rerouting…',
  ARRIVED_AT_STOP: 'You are at the delivery stop.',
  COMPLETED: 'All deliveries completed.',
  ERROR: 'Navigation is not available.',
}

/**
 * Navigation overlay for an active journey.
 * Top card: next maneuver, voice controls. Bottom bar: next stop, remaining
 * journey, delivery action. Values come from Valhalla and the real GPS fix.
 */
export default function NavigationHud({
  nav,
  hasRoute,
  state,
  waiting,
  status,
  accuracy,
  error,
  notice,
  rerouteFailed,
  nextStop,
  remainingCount,
  deliveredCount,
  totalCount,
  voiceOn,
  voiceSupported,
  onToggleVoice,
  onRepeat,
  onTestVoice,
  follow,
  onRecenter,
  onDeliver,
  onStop,
  onRetry,
  simulation,
  message,
}) {
  const weak = status === 'inaccurate' && Number.isFinite(accuracy) && accuracy > 100
  const upcoming = nav?.nextManeuver ?? null
  const canShowInstruction = hasRoute && !waiting && upcoming
  const walking = state === 'REQUESTING_LOCATION' || state === 'LOADING_ROUTE'

  return (
    <div className="nav-hud" aria-live="polite">
      {simulation?.enabled && (
        <p className="nav-hud__sim-badge" role="status">
          SIMULATION MODE — this is not your real position
        </p>
      )}

      <div className="nav-hud__top">
        <span className="nav-hud__arrow" aria-hidden="true">
          <ManeuverIcon kind={canShowInstruction ? upcoming.icon : 'straight'} />
        </span>
        <div className="nav-hud__copy">
          {!hasRoute && !walking && (
            <>
              <p className="nav-hud__text">Turn-by-turn guidance is not available</p>
              <p className="nav-hud__sub">
                {error ||
                  'The route has no road steps. Start the journey again to get directions.'}
              </p>
              {onRetry && (
                <button type="button" className="nav-hud__link" onClick={onRetry}>
                  Try again
                </button>
              )}
            </>
          )}

          {hasRoute && error && (
            <>
              <p className="nav-hud__text">Location or route problem</p>
              <p className="nav-hud__sub">{error}</p>
              {rerouteFailed && onRetry && (
                <button type="button" className="nav-hud__link" onClick={onRetry}>
                  Retry route update
                </button>
              )}
            </>
          )}

          {hasRoute && !error && waiting && (
            <>
              <p className="nav-hud__text">Waiting for GPS signal…</p>
              <p className="nav-hud__sub">
                {weak
                  ? `Your location is only accurate to about ±${Math.round(accuracy)} m. Move to an open area.`
                  : 'Voice directions start when your location is accurate.'}
              </p>
            </>
          )}

          {hasRoute && !error && !waiting && canShowInstruction && (
            <>
              <p className="nav-hud__distance">
                {formatNavDistance(upcoming.distanceMeters)}
              </p>
              <p className="nav-hud__text">{upcoming.text}</p>
              {nav?.currentRoad && <p className="nav-hud__sub">On {nav.currentRoad}</p>}
            </>
          )}

          {hasRoute && !error && !waiting && !canShowInstruction && (
            <>
              <p className="nav-hud__text">
                {state === 'ARRIVED_AT_STOP'
                  ? 'You have arrived at this stop'
                  : 'You have reached the end of this route'}
              </p>
              <p className="nav-hud__sub">
                Mark the delivery to continue, or end navigation.
              </p>
            </>
          )}

          {STATE_TEXT[state] && state !== 'ARRIVED_AT_STOP' && (
            <p className="nav-hud__notice">{STATE_TEXT[state]}</p>
          )}
          {weak && !waiting && state !== 'REROUTING' && (
            <p className="nav-hud__notice">
              Weak GPS signal (±{Math.round(accuracy)} m). Voice directions wait for a better
              fix.
            </p>
          )}
          {notice && <p className="nav-hud__notice">{notice}</p>}
        </div>

        <div className="nav-hud__side">
          <button
            type="button"
            className={`nav-hud__voice${voiceOn && voiceSupported ? ' nav-hud__voice--on' : ''}`}
            onClick={onToggleVoice}
            aria-pressed={Boolean(voiceOn && voiceSupported)}
            aria-label={voiceOn && voiceSupported ? 'Mute voice directions' : 'Turn on voice directions'}
            title={voiceOn && voiceSupported ? 'Mute voice directions' : 'Turn on voice directions'}
            disabled={!voiceSupported}
          >
            {voiceOn && voiceSupported ? <VolumeIcon /> : <MuteIcon />}
          </button>
          {voiceSupported && (
            <button
              type="button"
              className="nav-hud__icon-btn"
              onClick={onRepeat}
              aria-label="Repeat the last voice instruction"
              title="Repeat the last voice instruction"
            >
              Repeat
            </button>
          )}
        </div>
      </div>

      <div className="nav-hud__bottom">
        <div className="nav-hud__summary">
          <div className="nav-hud__stop">
            <p className="nav-hud__stop-label">{nextStop ? 'Next stop' : 'Deliveries'}</p>
            <p className="nav-hud__stop-name">
              {nextStop
                ? `Stop ${nextStop.order} · ${stopLabel(nextStop)}`
                : 'All deliveries completed'}
            </p>
          </div>

          {nav?.available && (
            <div className="nav-hud__stats" aria-label="Remaining journey">
              <span>
                <strong>{formatNavDistance(nav.remainingMeters)}</strong> left
              </span>
              <span>{formatNavDuration(nav.remainingSeconds)}</span>
              <span>ETA {formatEta(nav.etaMs)}</span>
            </div>
          )}
        </div>

        {!voiceSupported && (
          <p className="nav-hud__hint">
            Voice directions are not supported in this browser. Follow the card above.
          </p>
        )}
        {voiceSupported && voiceOn && (
          <p className="nav-hud__hint nav-hud__hint--voice">
            Voice assistant on. It tells you left, right and the distance to each turn.
            <button type="button" className="nav-hud__link" onClick={onTestVoice}>
              Test voice
            </button>
          </p>
        )}
        {message && <p className="nav-hud__hint">{message}</p>}

        <div className="nav-hud__buttons">
          {nextStop && (
            <button type="button" className="nav-hud__deliver" onClick={onDeliver}>
              <CheckIcon />
              Mark delivered
            </button>
          )}
          {!follow && (
            <button type="button" className="nav-hud__recenter" onClick={onRecenter}>
              <CrosshairIcon />
              Recenter
            </button>
          )}
          <button type="button" className="nav-hud__stop" onClick={onStop}>
            <StopIcon />
            End navigation
          </button>
        </div>

        <p className="nav-hud__count">
          Delivered {deliveredCount} of {totalCount} · Remaining stops: {remainingCount}
        </p>

        {simulation && (
          <div className="nav-hud__sim" role="group" aria-label="Simulation controls">
            <div className="nav-hud__sim-head">
              <span>Simulation</span>
              <button
                type="button"
                className="nav-hud__link"
                onClick={simulation.onToggle}
                aria-pressed={simulation.enabled}
              >
                {simulation.enabled ? 'Turn off' : 'Turn on'}
              </button>
            </div>
            {simulation.enabled && (
              <>
                <div className="nav-hud__sim-row">
                  <button type="button" className="nav-hud__icon-btn" onClick={simulation.onPlay}>
                    {simulation.playing ? 'Playing' : 'Play'}
                  </button>
                  <button type="button" className="nav-hud__icon-btn" onClick={simulation.onPause}>
                    Pause
                  </button>
                  <button type="button" className="nav-hud__icon-btn" onClick={simulation.onReset}>
                    Reset
                  </button>
                  <label className="nav-hud__sim-speed">
                    Speed
                    <select
                      value={simulation.speed}
                      onChange={(event) => simulation.onSpeed(Number(event.target.value))}
                      aria-label="Simulation speed"
                    >
                      {[1, 2, 4, 8].map((value) => (
                        <option key={value} value={value}>
                          {value}×
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="nav-hud__sim-row">
                  <button type="button" className="nav-hud__icon-btn" onClick={simulation.onJump}>
                    Jump to next turn
                  </button>
                  <button
                    type="button"
                    className="nav-hud__icon-btn"
                    onClick={() => simulation.onOffRoute(!simulation.offRoute)}
                    aria-pressed={simulation.offRoute}
                  >
                    {simulation.offRoute ? 'Back on route' : 'Move off route'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
