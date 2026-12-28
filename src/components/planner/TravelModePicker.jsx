import { useEffect, useState } from 'react'
import { modesRequest } from '../../api/geo'
import { useAuth } from '../../context/AuthContext'
import { FUELS, TRAVEL_MODES, allowedFuels, modeDetails } from '../../utils/vehicle'
import {
  CarIcon,
  CheckIcon,
  FuelIcon,
  ThreeWheelerIcon,
  TwoWheelerIcon,
  WalkingIcon,
} from '../icons'
import './TravelModePicker.css'

const MODE_ICONS = {
  walking: WalkingIcon,
  two_wheeler: TwoWheelerIcon,
  three_wheeler: ThreeWheelerIcon,
  four_wheeler: CarIcon,
}

const MODE_SUBTITLES = {
  walking: 'Walk to deliver',
  two_wheeler: 'Fast & flexible',
  three_wheeler: 'Compact & efficient',
  four_wheeler: 'More capacity',
}

/**
 * Travel-mode cards with the fuel choices the chosen vehicle allows.
 *
 * The server reports which routing profiles answered recently. A mode whose
 * profile is down is shown as unavailable with the reason — it is never routed
 * on a different profile instead.
 */
export default function TravelModePicker({ value, onChange, error }) {
  const { token } = useAuth()
  const [options, setOptions] = useState([])
  const [probeFailed, setProbeFailed] = useState(false)

  useEffect(() => {
    let live = true
    modesRequest(token)
      .then((data) => {
        if (live) setOptions(Array.isArray(data?.modes) ? data.modes : [])
      })
      .catch(() => {
        if (live) setProbeFailed(true)
      })
    return () => {
      live = false
    }
  }, [token])

  const details = modeDetails(value.mode)
  const fuels = allowedFuels(value.mode)
  const fuel = FUELS[value.fuel] ?? FUELS[fuels[0]] ?? FUELS.petrol
  const unavailable = options.filter((option) => !option.available)
  const selectedOption = options.find((option) => option.key === value.mode)
  const priceTitle = value.fuel === 'electric' ? 'Energy Price' : 'Fuel Price'

  const chooseMode = (mode) => {
    const nextFuels = allowedFuels(mode)
    onChange({
      mode,
      fuel: nextFuels.includes(value.fuel) ? value.fuel : (nextFuels[0] ?? ''),
    })
  }

  return (
    <section className="mode-picker" aria-labelledby="mode-title">
      <header className="mode-picker__head">
        <span className="planner__section-icon" aria-hidden="true">
          <CarIcon />
        </span>
        <div className="mode-picker__head-copy">
          <h2 className="planner__section-title" id="mode-title">
            Travel Mode (Optional)
          </h2>
          <p className="mode-picker__note">
            Default is Four-wheeler. Choose another mode only if you use it.
          </p>
        </div>
      </header>

      <div className="mode-picker__grid" role="radiogroup" aria-labelledby="mode-title">
        {TRAVEL_MODES.map((mode) => {
          const Icon = MODE_ICONS[mode.key]
          const reported = options.find((option) => option.key === mode.key)
          const available = reported ? reported.available : true
          const active = value.mode === mode.key

          return (
            <button
              key={mode.key}
              type="button"
              role="radio"
              aria-checked={active}
              className={`mode-card${active ? ' mode-card--active' : ''}${
                available ? '' : ' mode-card--off'
              }`}
              disabled={!available}
              title={available ? mode.profileLabel : reported?.unavailableReason}
              onClick={() => chooseMode(mode.key)}
            >
              {active && (
                <span className="mode-card__check" aria-hidden="true">
                  <CheckIcon />
                </span>
              )}
              <span className="mode-card__icon" aria-hidden="true">
                <Icon />
              </span>
              <span className="mode-card__copy">
                <strong>{mode.label}</strong>
                <span>{available ? MODE_SUBTITLES[mode.key] ?? mode.profileLabel : 'Not available now'}</span>
              </span>
            </button>
          )
        })}
      </div>

      {unavailable.length > 0 && (
        <ul className="mode-picker__alerts">
          {unavailable.map((option) => (
            <li key={option.key}>
              <strong>{option.label}:</strong> {option.unavailableReason}
            </li>
          ))}
        </ul>
      )}

      {probeFailed && (
        <p className="mode-picker__note">
          Mode availability could not be checked. All modes are shown.
        </p>
      )}

      {details.needsFuel ? (
        <div className="mode-picker__fuel">
          <div className="mode-picker__fuel-head">
            <span className="planner__section-icon" aria-hidden="true">
              <FuelIcon />
            </span>
            <p className="planner__section-title">Fuel / Energy Details (Optional)</p>
          </div>

          <div className="fuel-chips" role="radiogroup" aria-label="Fuel type">
            {fuels.map((fuelKey) => {
              const item = FUELS[fuelKey]
              const active = value.fuel === fuelKey
              return (
                <button
                  key={fuelKey}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`fuel-chip${active ? ' fuel-chip--active' : ''}`}
                  onClick={() => onChange({ fuel: fuelKey })}
                >
                  {item.label}
                </button>
              )
            })}
          </div>

          <div className="mode-picker__inputs">
            <label className="mode-picker__field">
              <span className="mode-picker__field-label">Mileage ({fuel.efficiencyUnit}) — optional</span>
              <span className="mode-picker__input-wrap">
                <span className="mode-picker__input-icon" aria-hidden="true">
                  <FuelIcon />
                </span>
                <input
                  className="mode-picker__input"
                  type="number"
                  min="0.1"
                  max="200"
                  step="0.1"
                  inputMode="decimal"
                  value={value.efficiency}
                  placeholder={fuel.efficiencyUnit}
                  onChange={(event) => onChange({ efficiency: event.target.value })}
                />
              </span>
            </label>

            <label className="mode-picker__field">
              <span className="mode-picker__field-label">
                {priceTitle} (₹/{fuel.priceUnit}) — optional
              </span>
              <span className="mode-picker__input-wrap">
                <span className="mode-picker__input-icon mode-picker__input-icon--rupee" aria-hidden="true">
                  ₹
                </span>
                <input
                  className="mode-picker__input"
                  type="number"
                  min="0.01"
                  max="10000"
                  step="0.01"
                  inputMode="decimal"
                  value={value.price}
                  placeholder="e.g. 106.00"
                  onChange={(event) => onChange({ price: event.target.value })}
                />
              </span>
            </label>
          </div>

          <p className="mode-picker__note mode-picker__note--fuel">
            {selectedOption?.available === false
              ? selectedOption.unavailableReason
              : 'Add mileage and price to see estimated fuel cost. The route works without them.'}
          </p>
        </div>
      ) : (
        <p className="mode-picker__walk">
          Walking needs no fuel. You will see distance and estimated walking time only.
        </p>
      )}

      {error && (
        <p className="mode-picker__error" role="alert" tabIndex={-1}>
          {error}
        </p>
      )}
    </section>
  )
}
