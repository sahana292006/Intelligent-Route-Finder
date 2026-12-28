import { FuelIcon } from '../icons'
import { calculateSavings } from '../../utils/comparison'
import { estimateEnergy, formatMoney } from '../../utils/vehicle'
import './RouteComparison.css'

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  if (seconds <= 0) return '0 min'
  const minutes = seconds / 60
  if (minutes < 120) return `${minutes.toFixed(1).replace(/\.0$/, '')} min`
  const totalMinutes = Math.round(minutes)
  const hours = Math.floor(totalMinutes / 60)
  const rest = totalMinutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

function formatSavedDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min'
  if (seconds < 60) return `${Math.round(seconds)} sec`
  const minutes = seconds / 60
  if (minutes < 10) return `${minutes.toFixed(1).replace(/\.0$/, '')} min`
  return formatDuration(seconds)
}

function formatPercent(value) {
  if (value === null) return '—'
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value > 0 && value < 0.05) return '<0.1%'
  return `${value.toFixed(1)}%`
}

/**
 * Compact before vs after card. Fuel cost is shown only when the optional
 * vehicle values are enough to calculate it for both routes.
 */
export default function RouteComparison({ comparison, vehicle }) {
  const before = comparison?.before
  const after = comparison?.after
  if (!before || !after) return null

  const beforeEnergy = estimateEnergy(before.distanceMeters, vehicle)
  const afterEnergy = estimateEnergy(after.distanceMeters, vehicle)
  const fuelAvailable = Boolean(beforeEnergy && afterEnergy)
  const savings = calculateSavings(
    before,
    after,
    fuelAvailable ? beforeEnergy.cost : null,
    fuelAvailable ? afterEnergy.cost : null,
  )
  const showSavings = Boolean(comparison.changed && savings.improved)
  const worseProposal =
    comparison.retainedOriginal &&
    ['worse-distance', 'worse-time', 'worse-distance-time'].includes(comparison.reason)

  return (
    <section className="compare" aria-labelledby="compare-title">
      <div className="compare__head">
        <h2 className="rp-heading" id="compare-title">
          Before vs After Optimization
        </h2>
        <span className={`compare__pill${showSavings ? ' compare__pill--good' : ''}`}>
          {showSavings ? 'Optimized' : 'Best route'}
        </span>
      </div>

      <table className="compare__table">
        <thead>
          <tr>
            <th scope="col">
              <span className="compare__sr">Measure</span>
            </th>
            <th scope="col">
              <span className="compare__dot compare__dot--before" aria-hidden="true" />
              Before
            </th>
            <th scope="col">
              <span className="compare__dot compare__dot--after" aria-hidden="true" />
              After
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Distance</th>
            <td>{formatDistance(before.distanceMeters)}</td>
            <td>{formatDistance(after.distanceMeters)}</td>
          </tr>
          <tr>
            <th scope="row">Travel time</th>
            <td>{formatDuration(before.durationSeconds)}</td>
            <td>{formatDuration(after.durationSeconds)}</td>
          </tr>
          {fuelAvailable && (
            <tr>
              <th scope="row">
                <FuelIcon />
                Fuel cost
              </th>
              <td>{formatMoney(beforeEnergy.cost)}</td>
              <td>{formatMoney(afterEnergy.cost)}</td>
            </tr>
          )}
        </tbody>
      </table>

      <p className="compare__hint">
        Estimated free-flow travel time, including stop time. Live traffic is not used.
      </p>

      {showSavings ? (
        <div className="savings" role="group" aria-label="Savings from optimization">
          <p className="savings__title">Savings</p>
          <dl className="savings__grid">
            <div>
              <dt>Distance saved</dt>
              <dd>{formatDistance(savings.distanceSavedMeters)}</dd>
            </div>
            <div>
              <dt>Time saved</dt>
              <dd>{formatSavedDuration(savings.timeSavedSeconds)}</dd>
            </div>
            <div>
              <dt>Distance reduction</dt>
              <dd>{formatPercent(savings.distancePercent)}</dd>
            </div>
            <div>
              <dt>Time reduction</dt>
              <dd>{formatPercent(savings.timePercent)}</dd>
            </div>
            {fuelAvailable && (
              <div className="savings__item--money">
                <dt>Money saved</dt>
                <dd>{formatMoney(savings.moneySaved)}</dd>
              </div>
            )}
          </dl>
        </div>
      ) : (
        <div className="compare__best" role="status">
          <p className="compare__best-title">You already have the best available route.</p>
          {worseProposal && (
            <p className="compare__best-note">
              The proposed stop order used more road distance or travel time, so the
              original route is kept as the recommended route.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
