import { AlertIcon, RoadIcon } from '../icons'
import { formatMoney } from '../../utils/vehicle'
import './TrafficAlertsPanel.css'

const STATUS = {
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
    label: 'Traffic data unavailable',
    hint: 'No live traffic data is available now.',
  },
}

const SAMPLE_STATUS = {
  light: 'light traffic',
  moderate: 'moderate traffic',
  heavy: 'heavy traffic',
}

function statusFromRatio(ratio) {
  if (!Number.isFinite(ratio)) return 'light'
  if (ratio > 1.6) return 'heavy'
  if (ratio > 1.11) return 'moderate'
  return 'light'
}

function liveStatusKey(live) {
  if (!live?.connected) return 'unavailable'
  if (STATUS[live.status]) return live.status
  // Fallback for an older server answer that has no status field.
  return statusFromRatio(Number(live.averageRatio))
}

function sampleStatusKey(sample) {
  if (sample?.roadClosure) return 'heavy'
  if (SAMPLE_STATUS[sample?.status]) return sample.status
  return statusFromRatio(Number(sample?.ratio))
}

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

function formatUpdated(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function Metric({ label, metrics }) {
  return (
    <div className="alt__col">
      <p className="alt__col-head">{label}</p>
      <p className="alt__metric">
        <span>Distance</span>
        <strong>{formatDistance(metrics.distanceMeters)}</strong>
      </p>
      <p className="alt__metric">
        <span>Travel time</span>
        <strong>{formatDuration(metrics.durationSeconds)}</strong>
      </p>
    </div>
  )
}

function AlternativeRoute({
  alternative,
  busy,
  warning,
  notice,
  onApply,
  onKeep,
}) {
  if (!alternative && !busy && !warning && !notice) return null

  return (
    <section className="alt" aria-labelledby="alt-title">
      <div className="alt__head">
        <h3 className="alt__title" id="alt-title">
          Alternative Route
        </h3>
        {alternative && (
          <span className="alt__badge">Alternative route available</span>
        )}
      </div>

      {busy && (
        <p className="alt__note" role="status">
          Checking for an alternative route…
        </p>
      )}

      {notice && !alternative && (
        <p className="alt__note" role="status">
          {notice}
        </p>
      )}

      {warning && (
        <p className="alt__warning" role="alert">
          <AlertIcon />
          {warning}
        </p>
      )}

      {alternative && (
        <>
          {alternative.response.avoidsClosedRoad && (
            <p className="alt__closure-note">
              The new route does not enter the reported closure area.
            </p>
          )}

          <div className="alt__compare">
            <Metric label="Current route" metrics={alternative.response.before} />
            <Metric
              label="Alternative route"
              metrics={alternative.response.after}
            />
          </div>

          <dl className="alt__changes">
            {(() => {
              const before = alternative.response.before
              const after = alternative.response.after
              const timeSaved = before.drivingSeconds - after.drivingSeconds
              const hasFuel = Boolean(before.fuelUnit && after.fuelUnit)
              const costSaved = hasFuel ? before.energyCost - after.energyCost : null
              return (
                <>
                  {Math.abs(timeSaved) >= 30 ? (
                    <div>
                      <dt>{timeSaved > 0 ? 'Potential time savings' : 'Extra time'}</dt>
                      <dd className={timeSaved > 0 ? 'alt__good' : 'alt__bad'}>
                        {formatDuration(Math.abs(timeSaved))}{' '}
                        {timeSaved > 0 ? 'saved' : 'added'}
                      </dd>
                    </div>
                  ) : (
                    <div>
                      <dt>Potential time savings</dt>
                      <dd>No real time change</dd>
                    </div>
                  )}
                  {costSaved !== null && (
                    <div>
                      <dt>
                        {Math.abs(costSaved) < 0.01
                          ? 'Fuel cost difference'
                          : costSaved > 0
                            ? 'Fuel cost saved'
                            : 'Fuel cost added'}
                      </dt>
                      <dd
                        className={
                          Math.abs(costSaved) < 0.01
                            ? ''
                            : costSaved > 0
                              ? 'alt__good'
                              : 'alt__bad'
                        }
                      >
                        {Math.abs(costSaved) < 0.01
                          ? 'No change'
                          : formatMoney(Math.abs(costSaved))}
                      </dd>
                    </div>
                  )}
                </>
              )
            })()}
          </dl>

          {alternative.response.orderChanged && (
            <p className="alt__note">
              The delivery order also changes to match this route.
            </p>
          )}

          <p className="alt__note">
            These values compare the current route with the route built by the routing
            engine. They are not estimated savings.
          </p>

          <div className="alt__actions">
            <button type="button" className="alt__apply" onClick={onApply}>
              Apply Alternative Route
            </button>
            <button type="button" className="alt__keep" onClick={onKeep}>
              Keep Current Route
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/**
 * One simple section for TomTom live traffic and road alerts.
 * Traffic comes from sampled points along this route, so it never claims full
 * road coverage. Technical values stay in the expandable details block.
 */
export default function TrafficAlertsPanel({
  live,
  liveError,
  busy,
  onCheckLive,
  alternative,
  alternativeWarning,
  trafficNotice,
  onApplyAlternative,
  onKeepCurrent,
}) {
  const liveKey = liveStatusKey(live)
  const liveStatus = STATUS[liveKey]
  const connected = Boolean(live?.connected)
  const alternativeBusy = busy === 'alternative'

  return (
    <section className="traffic" aria-labelledby="traffic-title">
      <div className="traffic__head">
        <div className="traffic__title-wrap">
          <span className="traffic__icon" aria-hidden="true">
            <RoadIcon />
          </span>
          <h2 className="traffic__title" id="traffic-title">
            Traffic &amp; Road Alerts
          </h2>
        </div>
        {connected && <span className="traffic__live-pill">LIVE DATA</span>}
      </div>

      <p className="traffic__hint">
        Traffic information comes from sample points along this route. It does not cover
        every road.
      </p>

      <button
        type="button"
        className="traffic__check"
        onClick={onCheckLive}
        disabled={Boolean(busy)}
      >
        {busy === 'live' ? 'Checking live traffic…' : 'Check live traffic'}
      </button>

      {liveError && (
        <p className="traffic__error" role="alert">
          <AlertIcon />
          {liveError}
        </p>
      )}

      {!live && !liveError && (
        <p className="traffic__note">
          Live traffic is optional. Press the button to check TomTom traffic for this route.
        </p>
      )}

      {live && (!live.configured || !connected) && (
        <div className="traffic__unavailable" role="status">
          <p className="traffic__status-label">Traffic data unavailable</p>
          <p className="traffic__status-hint">
            {!live.configured
              ? 'Live traffic is not connected on this server.'
              : live.message || 'Live traffic could not be checked right now.'}
          </p>
        </div>
      )}

      {connected && (
        <div className={`traffic__card traffic__card--${liveKey}`}>
          <div className="traffic__status">
            <span
              className={`traffic__dot traffic__dot--${liveKey}`}
              aria-hidden="true"
            />
            <div className="traffic__status-copy">
              <p className="traffic__status-label">{liveStatus.label}</p>
              <p className="traffic__status-hint">{liveStatus.hint}</p>
            </div>
          </div>

          {liveKey === 'light' && !live.roadClosureDetected && (
            <p className="traffic__clear">No traffic alerts detected</p>
          )}

          {live.roadClosureDetected && (
            <p className="traffic__closure" role="alert">
              <AlertIcon />
              <span>
                <strong>Road closure detected.</strong> A closure is reported near a checked
                location. An alternative route is shown only if the routing engine
                calculates one.
              </span>
            </p>
          )}

          <p className="traffic__legend">
            <span>
              <i className="traffic__legend-dot traffic__legend-dot--light" />
              Light
            </span>
            <span>
              <i className="traffic__legend-dot traffic__legend-dot--moderate" />
              Moderate
            </span>
            <span>
              <i className="traffic__legend-dot traffic__legend-dot--heavy" />
              Heavy
            </span>
            <span>
              <i className="traffic__legend-dot traffic__legend-dot--closure" />
              Closure
            </span>
            <span className="traffic__legend-note">shows checked points on the map</span>
          </p>

          <details className="traffic__details">
            <summary>Details from sampled locations</summary>
            <dl className="traffic__stats">
              <div>
                <dt>Locations checked</dt>
                <dd>{live.sampledPoints}</dd>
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
                <dt>Last updated</dt>
                <dd>{formatUpdated(live.lastUpdated)}</dd>
              </div>
              <div>
                <dt>Average travel time ratio</dt>
                <dd>{Number(live.averageRatio).toFixed(2)}×</dd>
              </div>
            </dl>
            {live.samples?.length > 0 && (
              <ul className="traffic__samples">
                {live.samples.map((sample, index) => (
                  <li key={`${sample.lat}-${sample.lon}-${index}`}>
                    {sample.roadClosure
                      ? 'Road closed reported'
                      : `${Math.round(sample.currentSpeedKmph)} km/h (free flow ${Math.round(
                          sample.freeFlowSpeedKmph,
                        )} km/h) — ${SAMPLE_STATUS[sampleStatusKey(sample)]}`}{' '}
                    · {Number(sample.ratio).toFixed(2)}×
                  </li>
                ))}
              </ul>
            )}
            <p className="traffic__note">{live.attribution}</p>
          </details>
        </div>
      )}

      {(connected || alternative || alternativeBusy || alternativeWarning) && (
        <AlternativeRoute
          alternative={alternative}
          busy={alternativeBusy}
          warning={alternativeWarning}
          notice={trafficNotice}
          onApply={onApplyAlternative}
          onKeep={onKeepCurrent}
        />
      )}
    </section>
  )
}
