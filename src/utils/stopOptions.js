export const PRIORITY_OPTIONS = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]

/** None is the default: no priority is selected unless the user chooses one. */
export const PRIORITY_CHOICES = [{ value: null, label: 'None' }, ...PRIORITY_OPTIONS]

export const PRIORITY_VALUES = PRIORITY_OPTIONS.map((option) => option.value)

export const PRIORITY_LABELS = Object.fromEntries(
  PRIORITY_OPTIONS.map((option) => [option.value, option.label]),
)

export const DELIVERY_DURATIONS = [10, 15, 20, 30, 45, 60]

export function formatDeliveryDuration(minutes) {
  return Number(minutes) === 60 ? '1 hour' : `${Number(minutes)} minutes`
}
