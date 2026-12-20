import { useRef } from 'react'
import { PRIORITY_CHOICES } from '../../utils/stopOptions'

/**
 * Compact optional priority control. "None" is a real choice: no priority is
 * sent, so the optimizer uses the balanced objective alone.
 */
export default function PriorityPicker({ id, value, onChange, label = 'Priority' }) {
  const buttons = useRef([])
  const current = PRIORITY_CHOICES.some((option) => option.value === value) ? value : null
  const activeIndex = Math.max(
    0,
    PRIORITY_CHOICES.findIndex((option) => option.value === current),
  )

  const move = (step) => {
    const nextIndex = (activeIndex + step + PRIORITY_CHOICES.length) % PRIORITY_CHOICES.length
    onChange(PRIORITY_CHOICES[nextIndex].value)
    requestAnimationFrame(() => buttons.current[nextIndex]?.focus())
  }

  return (
    <div
      className="priority-picker"
      id={id}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          event.preventDefault()
          move(1)
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          event.preventDefault()
          move(-1)
        }
      }}
    >
      {PRIORITY_CHOICES.map((option, index) => {
        const active = option.value === current
        return (
          <button
            key={option.value ?? 'none'}
            ref={(element) => {
              buttons.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            className={`priority-picker__btn${active ? ' priority-picker__btn--active' : ''}${
              option.value ? '' : ' priority-picker__btn--none'
            }`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
