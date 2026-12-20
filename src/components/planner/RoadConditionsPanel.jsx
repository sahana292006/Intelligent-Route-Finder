import { AlertIcon, RoadIcon, SparkIcon } from '../icons'
import { formatConsumption, formatMoney } from '../../utils/vehicle'
import './RoadConditionsPanel.css'

const CONDITIONS = [
  { key: 'moderate', label: 'Moderate traffic', hint: 'Time × 1.6' },
  { key: 'heavy', label: 'Heavy traffic', hint: 'Time × 3.0' },
  { key: 'road_closure', label: 'Road closure', hint: 'Must avoid' },
  { key: 'construction', label: 'Road construction', hint: 'Time × 2.0' },
  { key: 'restriction', label: 'Road restrictions', hint: 'Time × 1.8' },
]

/** Simple names for the traffic condition, in words a driver already knows. */
const LIVE_STATUS = {
  light: {
    label: 'Light Traffic',
    hint: 'Traffic moves close to normal speed at the checked locations.',
  },
  moderate: {
    label: 'Moderate Traffic',
    hint: 'Some checked locations are slower than normal. Allow more time.',
  },
  heavy: {
    label: 'Heavy Traffic',
    hint: 'Traffic is much slower than normal at the checked locations.',
  },
  unavailable: {
    label: 'Traffic Data Unavailable',
    hint: 'No live traffic data is available now.',
  },
}

const SAMPLE_STATUS = {
  light: 'light traffic',
  moderate: 'moderate traffic',
  heavy: 'heavy traffic',
}

function liveStatusKey(live) {
  if (!live?.connected) return 'unavailable'
  if (LIVE_STATUS[live.status]) return live.status
  // Fallback for an older server answer that has no status field.
  return statusFromRatio(Number(live.averageRatio))
}

function statusFromRatio(ratio) {
  if (!Number.isFinite(ratio)) return 'light'
  if (ratio > 1.6) return 'heavy'
  if (ratio > 1.11) return 'moderate'
  return 'light'
}

function sampleStatusKey(sample) {
  if (sample?.roadClosure) return 'heavy'
  if (SAMPLE_STATUS[sample?.status]) return sample.status
  return statusFromRatio(Number(sample?.ratio))
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`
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

/** The time of the TomTom answer, in the user's local clock. */
function formatUpdated(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Real difference between the route before and after the condition. */
function savingsRows(before, after) {
  if (!before || !after) return []
  const rows = []
  const time = (before.drivingSeconds ?? 0) - (after.drivingSeconds ?? 0)
  if (Number.isFinite(time) && Math.abs(time) >= 30) {
    rows.push({
      label: time >= 0 ? 'Driving time saved' : 'Driving time added',
      value: formatDuration(Math.abs(time)),
      good: time >= 0,
    })
  }
  const distance = (before.distanceMeters ?? 0) - (after.distanceMeters ?? 0)
  if (Number.isFinite(distance) && Math.abs(distance) >= 10) {
    rows.push({
      label: distance >= 0 ? 'Distance saved' : 'Distance added',
      value: formatDistance(Math.abs(distance)),
      good: distance >= 0,
    })
  }
  if (before.fuelUnit && after.fuelUnit) {
    const cost = (before.energyCost ?? 0) - (after.energyCost ?? 0)
    if (Number.isFinite(cost) && Math.abs(cost) >= 0.01) {
      rows.push({
        label: cost >= 0 ? 'Fuel cost saved' : 'Fuel cost added',
        value: formatMoney(Math.abs(cost)),
        good: cost >= 0,
      })
    }
  }
  return rows
}

function MetricColumn({ title, metrics, best = false }) {
  if (!metrics) return null
  const hasFuel = Boolean(metrics.fuelUnit)
  return (
    <div className={`conditions__col${best ? ' conditions__col--after' : ''}`}>
      <p className="conditions__col-head">{title}</p>
      <p className="conditions__metric">
        <span>Distance</span>
        <strong>{formatDistance(metrics.distanceMeters)}</strong>
      </p>
      <p className="conditions__metric">
        <span>Driving time</span>
        <strong>{formatDuration(metrics.drivingSeconds)}</strong>
      </p>
      <p className="conditions__metric">
        <span>Total time</span>
        <strong>{formatDuration(metrics.durationSeconds)}</strong>
      </p>
      {hasFuel && (
        <>
          <p className="conditions__metric">
            <span>Fuel</span>
            <strong>{formatConsumption(metrics.fuelAmount, metrics.fuelUnit)}</strong>
          </p>
          <p className="conditions__metric">
            <span>Cost</span>
            <strong>{formatMoney(metrics.energyCost)}</strong>
          </p>
        </>
      )}
    </div>
  )
}

/**
 * Road conditions panel on the route screen. Simulation is clearly labelled and
 * only shows LIVE DATA after a real TomTom answer arrives. The live data is
 * shown with plain words first; ratios and speeds stay in technical details.
 */
export default function RoadConditionsPanel({
  selectedType,
  onSelectType,
  zonePoint,
  radiusMeters,
  picking,
  onStartPick,
  onCancelPick,
  onApply,
  onReoptimize,
  onReset,
  onCheckLive,
  onApplyLive,
  busy,
  error,
  result,
  activeCondition,
  live,
  liveError,
  canReoptimize,
  reoptimizeHint,
  nameOfStop,
}) {
  const statusLabel = activeCondition
    ? activeCondition.live
      ? 'LIVE DATA'
      : 'SIMULATION'
    : 'NORMAL CONDITIONS'
  const statusTone = activeCondition ? (activeCondition.live ? 'live' : 'sim') : 'normal'
  const isBusy = Boolean(busy)
  const simulationSelected = selectedType !== 'normal' && selectedType !== 'live'
  const applyDisabled =
    isBusy ||
    selectedType === 'normal' ||
    (selectedType === 'live' && !live?.connected) ||
    (simulationSelected && !zonePoint)

  const liveKey = liveStatusKey(live)
  const liveStatus = LIVE_STATUS[liveKey]
  const changes = savingsRows(result?.before, result?.after)
  const hasChange = changes.length > 0

  return (
    <section className="conditions" aria-labelledby="conditions-title">
      <div className="conditions__head">
        <p className="map-screen__label" id="conditions-title">
          <RoadIcon />
          Road conditions
        </p>
        <span className={`conditions__status conditions__status--${statusTone}`}>
          {statusLabel}
        </span>
      </div>

      <p className="conditions__hint">
        Simulate traffic or road works on a stretch of this route. The road route, time,
        fuel and stop order are recalculated for real. This is a simulation, not live data.
      </p>

      <div className="conditions__types" role="group" aria-label="Choose a road condition">
        {CONDITIONS.map((condition) => (
          <button
            key={condition.key}
            type="button"
            className={`conditions__type${
              selectedType === condition.key ? ' conditions__type--active' : ''
            }${condition.key === 'road_closure' ? ' conditions__type--closure' : ''}`}
            onClick={() => onSelectType(condition.key)}
            aria-pressed={selectedType === condition.key}
            disabled={isBusy}
          >
            <span className="conditions__type-name">{condition.label}</span>
            <span className="conditions__type-hint">{condition.hint}</span>
          </button>
        ))}
      </div>

      {simulationSelected && (
        <div className="conditions__zone">
          <div className="conditions__zone-row">
            <p>
              <strong>Affected stretch:</strong>{' '}
              {zonePoint ? 'chosen on the route' : 'not chosen yet'}
              <span className="conditions__zone-radius"> · about {radiusMeters} m</span>
            </p>
            {picking ? (
              <button
                type="button"
                className="conditions__zone-btn"
                onClick={onCancelPick}
                disabled={isBusy}
              >
                Cancel picking
              </button>
            ) : (
              <button
                type="button"
                className="conditions__zone-btn"
                onClick={onStartPick}
                disabled={isBusy}
              >
                Pick stretch on map
              </button>
            )}
          </div>
          <p className="conditions__zone-hint">
            {picking
              ? 'Click the orange road line on the map where this condition applies.'
              : 'Click the map to move the affected stretch along this route.'}
          </p>
        </div>
      )}

      <div className="conditions__actions">
        <button
          type="button"
          className="conditions__btn conditions__btn--primary"
          onClick={onApply}
          disabled={applyDisabled}
        >
          {busy === 'apply' ? 'Recalculating…' : 'Apply Conditions'}
        </button>
        <button
          type="button"
          className="conditions__btn"
          onClick={onReoptimize}
          disabled={isBusy || !canReoptimize}
        >
          <SparkIcon />
          {busy === 'reopt' ? 'Re-optimizing…' : 'Re-optimize Route'}
        </button>
        <button
          type="button"
          className="conditions__btn conditions__btn--ghost"
          onClick={onReset}
          disabled={isBusy || (!activeCondition && selectedType === 'normal')}
        >
          {busy === 'reset' ? 'Resetting…' : 'Reset Road Conditions'}
        </button>
      </div>

      {reoptimizeHint && <p className="conditions__hint conditions__hint--small">{reoptimizeHint}</p>}

      <div className="conditions__live">
        <div className="conditions__live-head">
          <p className="conditions__live-title">Live traffic (TomTom)</p>
          {live?.connected && (
            <span className="conditions__status conditions__status--live">LIVE DATA</span>
          )}
          {live && !live.configured && (
            <span className="conditions__status conditions__status--off">NOT CONNECTED</span>
          )}
        </div>
        <div className="conditions__live-actions">
          <button
            type="button"
            className="conditions__btn conditions__btn--small"
            onClick={onCheckLive}
            disabled={isBusy}
          >
            {busy === 'live' ? 'Checking…' : 'Check live traffic'}
          </button>
          {live?.connected && (
            <button
              type="button"
              className="conditions__btn conditions__btn--small conditions__btn--primary"
              onClick={onApplyLive}
              disabled={isBusy}
            >
              {busy === 'apply' ? 'Applying…' : 'Apply live traffic'}
            </button>
          )}
        </div>

        {!live && (
          <p className="conditions__live-note">
            Optional. Needs a free TomTom API key on the server (TOMTOM_API_KEY). Without a
            key, only simulation is available.
          </p>
        )}
        {liveError && (
          <p className="conditions__error" role="alert">
            <AlertIcon />
            {liveError}
          </p>
        )}
        {live && !live.configured && (
          <p className="conditions__live-note">{live.note || live.message}</p>
        )}
        {live && live.configured && !live.connected && (
          <p className="conditions__error" role="alert">
            <AlertIcon />
            {live.message}
          </p>
        )}

        {live?.connected && (
          <div className={`conditions__live-data conditions__live-data--${liveKey}`}>
            <div className="conditions__live-status">
              <span
                className={`conditions__live-dot conditions__live-dot--${liveKey}`}
                aria-hidden="true"
              />
              <div className="conditions__live-status-copy">
                <p className="conditions__live-status-label">{liveStatus.label}</p>
                <p className="conditions__live-status-hint">{liveStatus.hint}</p>
              </div>
            </div>

            {live.roadClosureDetected && (
              <p className="conditions__closure-warn" role="alert">
                <AlertIcon />
                A road closure is reported near at least one checked location. The detour is
                shown only if the routing engine returns a road route around it.
              </p>
            )}

            <dl className="conditions__live-stats">
              <div>
                <dt>Traffic now</dt>
                <dd>{liveStatus.label}</dd>
              </div>
              <div>
                <dt>Slow locations</dt>
                <dd>
                  {live.slowPoints} of {live.sampledPoints}
                </dd>
              </div>
              <div>
                <dt>Road closure</dt>
                <dd>{live.roadClosureDetected ? 'Reported' : 'None reported'}</dd>
              </div>
              <div>
                <dt>Locations checked</dt>
                <dd>{live.sampledPoints}</dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>{formatUpdated(live.lastUpdated)}</dd>
              </div>
            </dl>

            <p className="conditions__legend">
              <span className="conditions__legend-item">
                <i className="conditions__legend-dot conditions__legend-dot--light" />
                Light
              </span>
              <span className="conditions__legend-item">
                <i className="conditions__legend-dot conditions__legend-dot--moderate" />
                Moderate
              </span>
              <span className="conditions__legend-item">
                <i className="conditions__legend-dot conditions__legend-dot--heavy" />
                Heavy
              </span>
              <span className="conditions__legend-item">
                <i className="conditions__legend-dot conditions__legend-dot--closure" />
                Closure
              </span>
              <span className="conditions__legend-note">marks on the map</span>
            </p>

            <details className="conditions__tech">
              <summary>Technical details</summary>
              <dl className="conditions__live-stats">
                <div>
                  <dt>Average ratio</dt>
                  <dd>{Number(live.averageRatio).toFixed(2)}×</dd>
                </div>
                <div>
                  <dt>Slow points</dt>
                  <dd>
                    {live.slowPoints}/{live.sampledPoints}
                  </dd>
                </div>
                <div>
                  <dt>Closure flag</dt>
                  <dd>{live.roadClosureDetected ? 'true' : 'false'}</dd>
                </div>
              </dl>
              {live.samples?.length > 0 && (
                <ul className="conditions__samples">
                  {live.samples.map((sample, index) => (
                    <li key={`${sample.lat}-${sample.lon}-${index}`}>
                      {sample.roadClosure
                        ? 'Road closed reported'
                        : `${Math.round(sample.currentSpeedKmph)} km/h (free flow ${Math.round(
                            sample.freeFlowSpeedKmph,
                          )} km/h) — ${SAMPLE_STATUS[sample.status] ?? 'checked'}`}{' '}
                      · {Number(sample.ratio).toFixed(2)}×
                    </li>
                  ))}
                </ul>
              )}
              <p className="conditions__note">
                {live.message} {live.attribution} {live.note}
              </p>
            </details>
          </div>
        )}
      </div>

      {error && (
        <p className="conditions__error" role="alert">
          <AlertIcon />
          {error}
        </p>
      )}

      {result && (
        <div
          className={`conditions__result${
            result.feasible ? '' : ' conditions__result--blocked'
          }`}
        >
          <p className="conditions__result-title">
            {result.feasible
              ? `${result.conditionLabel} — recalculated`
              : `No feasible route — ${result.conditionLabel}`}
          </p>
          <div className="conditions__badges">
            <span
              className={`conditions__status conditions__status--${
                result.live ? 'live' : result.simulated ? 'sim' : 'normal'
              }`}
            >
              {result.statusLabel}
            </span>
            {result.detourUsed && <span className="conditions__badge">Real OSRM detour</span>}
            {result.avoidsClosedRoad && (
              <span className="conditions__badge conditions__badge--safe">
                Closed road avoided
              </span>
            )}
            {result.orderChanged && (
              <span className="conditions__badge">Stop order changed</span>
            )}
            {result.journeyActive && (
              <span className="conditions__badge">From current position</span>
            )}
          </div>

          <p className="conditions__result-message">{result.message}</p>

          {result.feasible && (
            <div className="conditions__compare">
              <MetricColumn title="Before conditions" metrics={result.before} />
              <MetricColumn title="With conditions" metrics={result.after} best />
            </div>
          )}

          {result.feasible && (
            <div className="conditions__savings">
              <p className="conditions__savings-head">Change with this route</p>
              {hasChange ? (
                <dl className="conditions__savings-list">
                  {changes.map((row) => (
                    <div key={row.label}>
                      <dt>{row.label}</dt>
                      <dd className={row.good ? 'conditions__good' : 'conditions__bad'}>
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="conditions__note">
                  No real change in driving time, distance or fuel cost.
                </p>
              )}
              <p className="conditions__note">
                These values compare the two routes built by the routing engine. They are not
                estimated savings.
              </p>
            </div>
          )}

          {result.orderChanged && nameOfStop && (
            <p className="conditions__order">
              <strong>New stop order:</strong>{' '}
              {result.order.map((key) => nameOfStop(key)).join(' → ')}
            </p>
          )}

          {result.conditionNote && <p className="conditions__note">{result.conditionNote}</p>}

          {result.reasons?.length > 0 && (
            <ul className="conditions__reasons">
              {result.reasons.map((reason, index) => (
                <li key={`${index}-${reason}`}>{reason}</li>
              ))}
            </ul>
          )}

          {result.note && <p className="conditions__note">{result.note}</p>}

          {!result.feasible && (
            <p className="conditions__note">
              The route on screen was not changed. Move the condition to another stretch or
              reset road conditions.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
