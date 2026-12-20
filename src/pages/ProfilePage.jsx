import { useState } from 'react'
import { Link } from 'react-router-dom'
import AppHeader from '../components/layout/AppHeader'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import FormField from '../components/ui/FormField'
import { ApiError } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { validateName, validatePhone } from '../utils/validation'
import {
  FUELS,
  TRAVEL_MODES,
  allowedFuels,
  isMotorised,
  modeDetails,
  normaliseVehicle,
  vehicleProblem,
} from '../utils/vehicle'
import './ProfilePage.css'

function savedVehicleOf(user) {
  if (!user?.defaultMode) return null
  return normaliseVehicle({
    mode: user.defaultMode,
    fuel: user.defaultFuel,
    efficiency: user.defaultEfficiency ?? '',
    price: user.defaultPrice ?? '',
  })
}

export default function ProfilePage() {
  const { user, updateProfile } = useAuth()

  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [vehicle, setVehicle] = useState(() => savedVehicleOf(user))
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  const initial = (fullName.trim()[0] || user?.email?.[0] || 'T').toUpperCase()
  const modeInfo = vehicle ? modeDetails(vehicle.mode) : null
  const fuelInfo = vehicle && isMotorised(vehicle) ? FUELS[vehicle.fuel] : null

  const change = (setter, field) => (event) => {
    setter(event.target.value)
    setSaved(false)
    setFormError('')
    setErrors((current) => (current[field] ? { ...current, [field]: '' } : current))
  }

  const changeMode = (event) => {
    const mode = event.target.value
    setVehicle(mode ? normaliseVehicle({ ...(vehicle ?? {}), mode }) : null)
    setSaved(false)
    setFormError('')
    setErrors((current) => (current.vehicle ? { ...current, vehicle: '' } : current))
  }

  const changeVehicle = (patch) => {
    setVehicle((current) => (current ? normaliseVehicle({ ...current, ...patch }) : current))
    setSaved(false)
    setFormError('')
    setErrors((current) => (current.vehicle ? { ...current, vehicle: '' } : current))
  }

  const reset = () => {
    setFullName(user?.fullName ?? '')
    setPhone(user?.phone ?? '')
    setVehicle(savedVehicleOf(user))
    setErrors({})
    setFormError('')
    setSaved(false)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    const nextErrors = {
      fullName: validateName(fullName),
      phone: validatePhone(phone),
      vehicle: vehicle ? vehicleProblem(vehicle) : '',
    }
    setErrors(nextErrors)
    setSaved(false)
    if (Object.values(nextErrors).some(Boolean)) return

    setSaving(true)
    setFormError('')
    try {
      await updateProfile({
        fullName: fullName.trim(),
        phone: phone.trim(),
        defaultMode: vehicle?.mode ?? null,
        defaultFuel: vehicle?.fuel ?? null,
        defaultEfficiency: vehicle ? Number(vehicle.efficiency) : null,
        defaultPrice: vehicle ? Number(vehicle.price) : null,
      })
      setSaved(true)
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors((current) => ({ ...current, ...error.fieldErrors }))
        setFormError(error.message)
      } else {
        setFormError('Unable to save your profile right now. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="profile">
      <AppHeader />

      <main className="profile__main">
        <div className="profile__intro">
          <div>
            <p className="profile__eyebrow">Account settings</p>
            <h1 className="profile__title">Your profile</h1>
            <p className="profile__subtitle">
              These details prefill the delivery person and the vehicle whenever you plan a
              journey.
            </p>
          </div>
          <Link className="profile__back" to="/dashboard">
            Back to dashboard
          </Link>
        </div>

        <section className="profile__card" aria-label="Profile details">
          <aside className="profile__summary">
            <span className="profile__avatar" aria-hidden="true">
              {initial}
            </span>
            <p className="profile__name">{fullName.trim() || 'Your name'}</p>
            <p className="profile__email">{user?.email}</p>
            <p className="profile__note">
              Your email is the address you sign in with, so it stays read-only here.
            </p>

            <div className="profile__summary-vehicle">
              <p className="profile__summary-label">Default vehicle</p>
              <p className="profile__summary-value">
                {vehicle
                  ? `${modeInfo.label}${fuelInfo ? ` · ${fuelInfo.label}` : ' · no fuel'}`
                  : 'Not set yet'}
              </p>
              {fuelInfo && vehicle.efficiency && vehicle.price && (
                <p className="profile__summary-sub">
                  {vehicle.efficiency} {fuelInfo.efficiencyUnit} · ₹{vehicle.price}{' '}
                  {fuelInfo.priceLabel}
                </p>
              )}
            </div>

            <Link className="profile__cta" to="/planner">
              Plan a journey
            </Link>
          </aside>

          <div className="profile__form-wrap">
            {formError && (
              <div className="profile__alert">
                <Alert tone="error">{formError}</Alert>
              </div>
            )}
            {saved && (
              <div className="profile__alert">
                <Alert tone="success">
                  Profile saved. The route planner now uses these details.
                </Alert>
              </div>
            )}

            <form className="profile__form" onSubmit={handleSubmit} noValidate>
              <FormField
                id="profile-name"
                label="Full name"
                name="fullName"
                type="text"
                placeholder="Alex Morgan"
                autoComplete="name"
                value={fullName}
                onChange={change(setFullName, 'fullName')}
                error={errors.fullName}
                hint="Shown on the dashboard and used as the delivery person's name."
              />

              <FormField
                id="profile-phone"
                label={
                  <span>
                    Phone number <span className="profile__opt">(Optional)</span>
                  </span>
                }
                name="phone"
                type="tel"
                placeholder="e.g. +1 555 018 2244"
                autoComplete="tel"
                value={phone}
                onChange={change(setPhone, 'phone')}
                error={errors.phone}
                hint="Prefills the contact number on the route planner. You can still change it per trip."
              />

              <FormField
                id="profile-email"
                label="Email address"
                name="email"
                type="email"
                value={user?.email ?? ''}
                readOnly
                disabled
                hint="Sign-in email — this cannot be changed here."
              />

              <section className="profile__vehicle" aria-labelledby="profile-vehicle-title">
                <div className="profile__vehicle-head">
                  <h2 className="profile__section-title" id="profile-vehicle-title">
                    Vehicle preference
                  </h2>
                  <p className="profile__section-hint">
                    Used as the default travel mode, fuel, efficiency and price on every new
                    journey. You can still change them per trip.
                  </p>
                </div>

                <div className="profile__vehicle-row">
                  <label className="profile__select-field">
                    <span className="profile__select-label">Vehicle type</span>
                    <select
                      className="profile__select"
                      value={vehicle?.mode ?? ''}
                      onChange={changeMode}
                    >
                      <option value="">No saved vehicle</option>
                      {TRAVEL_MODES.map((mode) => (
                        <option key={mode.key} value={mode.key}>
                          {mode.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {vehicle && isMotorised(vehicle) && (
                    <label className="profile__select-field">
                      <span className="profile__select-label">Fuel type</span>
                      <select
                        className="profile__select"
                        value={vehicle.fuel}
                        onChange={(event) => changeVehicle({ fuel: event.target.value })}
                      >
                        {allowedFuels(vehicle.mode).map((key) => (
                          <option key={key} value={key}>
                            {FUELS[key].label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {vehicle && isMotorised(vehicle) && (
                  <div className="profile__vehicle-row">
                    <label className="profile__select-field">
                      <span className="profile__select-label">
                        Efficiency{' '}
                        <span className="profile__opt">({fuelInfo.efficiencyUnit})</span>
                      </span>
                      <input
                        className="profile__select"
                        type="number"
                        min="0.1"
                        max="200"
                        step="0.1"
                        inputMode="decimal"
                        placeholder={`e.g. 45`}
                        value={vehicle.efficiency}
                        onChange={(event) =>
                          changeVehicle({ efficiency: event.target.value })
                        }
                      />
                    </label>
                    <label className="profile__select-field">
                      <span className="profile__select-label">
                        {fuelInfo.label} price{' '}
                        <span className="profile__opt">(₹ {fuelInfo.priceLabel})</span>
                      </span>
                      <input
                        className="profile__select"
                        type="number"
                        min="0.01"
                        max="10000"
                        step="0.01"
                        inputMode="decimal"
                        placeholder={`e.g. 104.50`}
                        value={vehicle.price}
                        onChange={(event) => changeVehicle({ price: event.target.value })}
                      />
                    </label>
                  </div>
                )}

                {vehicle && !isMotorised(vehicle) && (
                  <p className="profile__section-hint">
                    Walking needs no fuel. You see distance and walking time only.
                  </p>
                )}

                {errors.vehicle && (
                  <p className="profile__vehicle-error" role="alert">
                    {errors.vehicle}
                  </p>
                )}
              </section>

              <div className="profile__actions">
                <Button type="submit" loading={saving} loadingText="Saving…">
                  Save changes
                </Button>
                <button type="button" className="profile__reset" onClick={reset}>
                  Reset
                </button>
              </div>
            </form>
          </div>
        </section>
      </main>
    </div>
  )
}
