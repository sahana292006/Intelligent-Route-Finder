/**
 * Travel modes, fuel types and the cost formula, shared by the planner, the
 * route screen and the shared route page.
 *
 * The project stores no fuel price and no vehicle mileage. Every number below
 * comes from the user.
 */

export const CURRENCY = 'INR'
export const CURRENCY_SYMBOL = '₹'

export const FUELS = {
  petrol: {
    key: 'petrol',
    label: 'Petrol',
    efficiencyUnit: 'km/L',
    priceUnit: 'L',
    priceLabel: 'per litre',
    consumptionUnit: 'litres',
  },
  diesel: {
    key: 'diesel',
    label: 'Diesel',
    efficiencyUnit: 'km/L',
    priceUnit: 'L',
    priceLabel: 'per litre',
    consumptionUnit: 'litres',
  },
  cng: {
    key: 'cng',
    label: 'CNG',
    efficiencyUnit: 'km/kg',
    priceUnit: 'kg',
    priceLabel: 'per kg',
    consumptionUnit: 'kg',
  },
  electric: {
    key: 'electric',
    label: 'Electricity',
    efficiencyUnit: 'km/kWh',
    priceUnit: 'kWh',
    priceLabel: 'per kWh',
    consumptionUnit: 'kWh',
  },
}

export const TRAVEL_MODES = [
  {
    key: 'walking',
    label: 'Walking',
    needsFuel: false,
    fuels: [],
    profileLabel: 'Foot paths and walking times',
  },
  {
    key: 'two_wheeler',
    label: 'Two-wheeler',
    needsFuel: true,
    fuels: ['petrol', 'electric'],
    profileLabel: 'Car road network, free-flow times',
  },
  {
    key: 'three_wheeler',
    label: 'Three-wheeler',
    needsFuel: true,
    fuels: ['petrol', 'cng', 'electric'],
    profileLabel: 'Car road network, free-flow times',
  },
  {
    key: 'four_wheeler',
    label: 'Four-wheeler',
    needsFuel: true,
    fuels: ['petrol', 'diesel', 'cng', 'electric'],
    profileLabel: 'Car road network, free-flow times',
  },
]

export const DEFAULT_VEHICLE = {
  mode: 'four_wheeler',
  fuel: 'petrol',
  efficiency: '',
  price: '',
}

export function modeDetails(modeKey) {
  return TRAVEL_MODES.find((mode) => mode.key === modeKey) ?? TRAVEL_MODES[3]
}

export function allowedFuels(modeKey) {
  return modeDetails(modeKey).fuels
}

/** Keeps a stored vehicle valid: a fuel that the mode allows, else the first one. */
export function normaliseVehicle(value) {
  const source = value && typeof value === 'object' ? value : {}
  const mode = TRAVEL_MODES.some((item) => item.key === source.mode)
    ? source.mode
    : DEFAULT_VEHICLE.mode
  const fuels = allowedFuels(mode)
  const fuel = fuels.includes(source.fuel) ? source.fuel : (fuels[0] ?? '')

  return {
    mode,
    fuel,
    efficiency: String(source.efficiency ?? ''),
    price: String(source.price ?? ''),
  }
}

export function isMotorised(vehicle) {
  return modeDetails(vehicle?.mode).needsFuel
}

/** Empty string when the vehicle inputs are usable, else the message to show. */
export function vehicleProblem(vehicle) {
  const details = modeDetails(vehicle?.mode)
  if (!details.needsFuel) return ''

  const fuel = FUELS[vehicle?.fuel]
  if (!fuel) return 'Choose a fuel type for this vehicle.'

  const efficiency = Number(vehicle.efficiency)
  if (!vehicle.efficiency || !Number.isFinite(efficiency) || efficiency <= 0) {
    return `Enter your vehicle's efficiency in ${fuel.efficiencyUnit}.`
  }
  if (efficiency > 200) return `Efficiency must be 200 ${fuel.efficiencyUnit} or less.`

  const price = Number(vehicle.price)
  if (!vehicle.price || !Number.isFinite(price) || price <= 0) {
    return `Enter the ${fuel.label.toLowerCase()} price ${fuel.priceLabel}.`
  }
  if (price > 10000) return 'Price must be 10000 or less per unit.'

  return ''
}

/**
 * Planner check: fuel details are optional. Only values the user entered are
 * checked, so a route still works when mileage or price is missing.
 */
export function optionalVehicleProblem(vehicle) {
  const details = modeDetails(vehicle?.mode)
  if (!details.needsFuel) return ''

  const fuel = FUELS[vehicle?.fuel]
  if (!fuel) return 'Choose a fuel type for this vehicle.'

  const efficiencyText = String(vehicle?.efficiency ?? '').trim()
  if (efficiencyText) {
    const efficiency = Number(efficiencyText)
    if (!Number.isFinite(efficiency) || efficiency <= 0) {
      return `Efficiency must be more than 0 ${fuel.efficiencyUnit}.`
    }
    if (efficiency > 200) return `Efficiency must be 200 ${fuel.efficiencyUnit} or less.`
  }

  const priceText = String(vehicle?.price ?? '').trim()
  if (priceText) {
    const price = Number(priceText)
    if (!Number.isFinite(price) || price <= 0) return 'Price must be more than 0.'
    if (price > 10000) return 'Price must be 10000 or less per unit.'
  }

  return ''
}

/**
 * consumption = kilometres / efficiency
 * cost        = consumption × price per litre, kg or kWh
 * Returns null for walking, and when the inputs are not usable yet.
 */
export function estimateEnergy(meters, vehicle) {
  if (!Number.isFinite(meters) || meters <= 0) return null
  // Walking has no fuel figure at all.
  if (!isMotorised(vehicle)) return null
  if (vehicleProblem(vehicle)) return null

  const fuel = FUELS[vehicle.fuel]
  if (!fuel) return null
  const efficiency = Number(vehicle.efficiency)
  const price = Number(vehicle.price)
  const consumption = meters / 1000 / efficiency
  const cost = consumption * price

  return {
    fuelType: fuel.key,
    fuelLabel: fuel.label,
    efficiency,
    efficiencyUnit: fuel.efficiencyUnit,
    pricePerUnit: price,
    priceUnit: fuel.priceUnit,
    priceLabel: fuel.priceLabel,
    consumption,
    consumptionUnit: fuel.consumptionUnit,
    cost,
    currency: CURRENCY,
  }
}

export function formatMoney(value) {
  if (!Number.isFinite(value)) return '—'
  return `${CURRENCY_SYMBOL}${value.toFixed(2)}`
}

export function formatConsumption(value, unit) {
  if (!Number.isFinite(value)) return '—'
  return `${value.toFixed(2)} ${unit}`
}
