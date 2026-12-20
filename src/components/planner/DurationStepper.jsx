import { DELIVERY_DURATIONS, formatDeliveryDuration } from '../../utils/stopOptions'

/**
 * Small increment/decrement control for the delivery duration. No clock, popup
 * or dropdown opens: the arrows move through the allowed durations in order.
 */
export default function DurationStepper({ id, value, onChange, label = 'Delivery duration' }) {
  const found = DELIVERY_DURATIONS.indexOf(Number(value))
  const index = found >= 0 ? found : 0
  const current = DELIVERY_DURATIONS[index]

  const nudge = (step) => {
    const nextIndex = index + step
    if (nextIndex < 0 || nextIndex >= DELIVERY_DURATIONS.length) return
    onChange(DELIVERY_DURATIONS[nextIndex])
  }

  return (
    <div className="duration-stepper" id={id} role="group" aria-label={label}>
      <span className="duration-stepper__value" aria-live="polite">
        {formatDeliveryDuration(current)}
      </span>
      <span className="duration-stepper__buttons">
        <button
          type="button"
          className="duration-stepper__btn"
          onClick={() => nudge(1)}
          disabled={index >= DELIVERY_DURATIONS.length - 1}
          aria-label={`Increase ${label.toLowerCase()}`}
          title="Increase delivery duration"
        >
          <span aria-hidden="true">▲</span>
        </button>
        <button
          type="button"
          className="duration-stepper__btn"
          onClick={() => nudge(-1)}
          disabled={index <= 0}
          aria-label={`Decrease ${label.toLowerCase()}`}
          title="Decrease delivery duration"
        >
          <span aria-hidden="true">▼</span>
        </button>
      </span>
    </div>
  )
}
