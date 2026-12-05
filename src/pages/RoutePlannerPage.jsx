import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Logo from '../components/brand/Logo'
import FormField from '../components/ui/FormField'
import { useAuth } from '../context/AuthContext'
import './RoutePlannerPage.css'

const EMPTY_START_ERROR = 'Starting location is required.'
const EMPTY_NAME_ERROR = 'Delivery person name is required.'

/* ---------------- Icons ---------------- */

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8.4" r="3.8" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M4.8 20.2c.5-3.6 3.6-5.7 7.2-5.7s6.7 2.1 7.2 5.7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7.1 3.6h2.5l1.5 3.7-1.9 1.4a11.4 11.4 0 0 0 5.1 5.1l1.4-1.9 3.7 1.5v2.5a2.2 2.2 0 0 1-2.4 2.2C10.4 17.5 6.5 13.6 4.9 6a2.2 2.2 0 0 1 2.2-2.4Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PinIcon({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21.4s7.4-6.6 7.4-12A7.4 7.4 0 0 0 4.6 9.4c0 5.4 7.4 12 7.4 12Z"
        fill="currentColor"
      />
      <circle cx="12" cy="9.2" r="2.6" fill="#FFF7E8" />
    </svg>
  )
}

function StartPinIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21.4s7.4-6.6 7.4-12A7.4 7.4 0 0 0 4.6 9.4c0 5.4 7.4 12 7.4 12Z"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <circle cx="12" cy="9.2" r="2.8" fill="currentColor" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 4.5v11M4.5 10h11"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4.4 6h11.2M8 3.8h4M6.3 6l.7 9.1a1.3 1.3 0 0 0 1.3 1.1h3.4a1.3 1.3 0 0 0 1.3-1.1L13.7 6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4 10h11M11.2 5.6 15.6 10l-4.4 4.4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="m5 10.4 3.3 3.3L15 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function DashboardIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3.4 8.1 10 3l6.6 5.1v7.6a1.3 1.3 0 0 1-1.3 1.3H4.7a1.3 1.3 0 0 1-1.3-1.3Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M7.9 17v-4.6h4.2V17" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

function RouteIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="5" cy="15" r="2.2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="15" cy="5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M7.2 15h3.4a3 3 0 0 0 0-6h-1.2a3 3 0 0 1 0-6h2.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}

function StackIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="3.4" y="4" width="13.2" height="12" rx="2.4" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6.8 8h6.4M6.8 11.4h4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M12.4 6V4.6A1.6 1.6 0 0 0 10.8 3H4.6A1.6 1.6 0 0 0 3 4.6v10.8A1.6 1.6 0 0 0 4.6 17h6.2a1.6 1.6 0 0 0 1.6-1.6V14"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M8.6 10h8.2M14 7.2 16.8 10 14 12.8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="m6.4 8.2 3.6 3.6 3.6-3.6"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/* ---------------- Illustrations ---------------- */

/** Hero illustration: delivery rider on a scooter. */
function JourneyArt() {
  return (
    <img
      className="planner__art"
      src="/assets/hero-city-scene.jpg"
      width="1248"
      height="832"
      alt="Delivery rider on an orange scooter with a yellow delivery box, in front of a softly faded city skyline, trees and a dashed route line with location pins."
      decoding="async"
    />
  )
}

/** Small route vignette for the sidebar footer. */
function SidebarArt() {
  return (
    <svg className="planner__side-art" viewBox="0 0 220 130" fill="none" aria-hidden="true">
      <path
        d="M18 104C46 104 44 72 72 72s30 26 58 26 30-44 56-44"
        stroke="#FFBF47"
        strokeOpacity="0.55"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeDasharray="3 9"
      />
      <circle cx="18" cy="104" r="6" fill="#FFBF47" />
      <circle cx="18" cy="104" r="2.4" fill="#5A3825" />
      <g transform="translate(186 54)">
        <path d="M0 0c0 0-13-11.7-13-20.8a13 13 0 1 1 26 0C13-11.7 0 0 0 0Z" fill="#F47721" />
        <circle cy="-20.8" r="4.4" fill="#FFF7E8" />
      </g>
      <g transform="translate(92 86)" opacity="0.9">
        <rect x="0" y="0" width="30" height="24" rx="4" fill="#FFBF47" />
        <path d="M0 8h30" stroke="#5A3825" strokeOpacity="0.22" strokeWidth="2" />
        <path d="M15 0v24" stroke="#5A3825" strokeOpacity="0.18" strokeWidth="2" />
      </g>
    </svg>
  )
}

/** Road with pins for the journey summary card. */
function SummaryArt() {
  return (
    <svg className="planner__summary-art" viewBox="0 0 220 110" fill="none" aria-hidden="true">
      <path
        d="M8 84C50 84 46 40 92 40c38 0 42 34 84 34 12 0 22-4 30-10"
        stroke="#F47721"
        strokeOpacity="0.35"
        strokeWidth="14"
        strokeLinecap="round"
      />
      <path
        d="M8 84C50 84 46 40 92 40c38 0 42 34 84 34 12 0 22-4 30-10"
        stroke="#FFF7E8"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeDasharray="4 11"
      />
      <circle cx="8" cy="84" r="7" fill="#FFF7E8" stroke="#F47721" strokeWidth="2.4" />
      <g transform="translate(202 56)">
        <path d="M0 0c0 0-13-11.7-13-20.8a13 13 0 1 1 26 0C13-11.7 0 0 0 0Z" fill="#5A3825" />
        <circle cy="-20.8" r="4.4" fill="#FFBF47" />
      </g>
      <g transform="translate(78 18)" opacity="0.95">
        <rect x="0" y="0" width="34" height="26" rx="5" fill="#FFBF47" />
        <path d="M0 9h34" stroke="#5A3825" strokeOpacity="0.2" strokeWidth="2" />
        <path d="M17 0v26" stroke="#5A3825" strokeOpacity="0.16" strokeWidth="2" />
      </g>
    </svg>
  )
}

/* ---------------- Page ---------------- */

export default function RoutePlannerPage() {
  const { user, signOut } = useAuth()

  // Saved profile details seed the delivery person; edits below stay trip-specific.
  const profileDefaults = { name: user?.fullName ?? '', contact: user?.phone ?? '' }

  const [person, setPerson] = useState({ ...profileDefaults, gender: '' })
  const [start, setStart] = useState('')
  const [destinations, setDestinations] = useState(() => [{ id: 'stop-1', value: '' }])
  const [errors, setErrors] = useState({
    name: '',
    start: '',
    destinations: {},
    form: '',
  })
  const [confirmed, setConfirmed] = useState(null)

  const nextId = useRef(2)
  const addButtonRef = useRef(null)

  const firstName = user?.fullName?.trim().split(' ')[0] || ''
  const initial = (firstName[0] || user?.email?.[0] || 'D').toUpperCase()

  const updatePerson = (field, value) => {
    setPerson((current) => ({ ...current, [field]: value }))
    setConfirmed(null)
    if (field === 'name') {
      setErrors((current) => (current.name ? { ...current, name: '' } : current))
    }
  }

  const updateStart = (value) => {
    setStart(value)
    setConfirmed(null)
    setErrors((current) =>
      current.start ? { ...current, start: '' } : current.form ? { ...current, form: '' } : current,
    )
  }

  const updateDestination = (id, value) => {
    setDestinations((current) =>
      current.map((destination) => (destination.id === id ? { ...destination, value } : destination)),
    )
    setConfirmed(null)
    setErrors((current) => {
      if (!current.destinations[id] && !current.form) return current
      const nextDestinations = { ...current.destinations }
      delete nextDestinations[id]
      return { ...current, destinations: nextDestinations, form: '' }
    })
  }

  const addDestination = () => {
    const destination = { id: `stop-${nextId.current}`, value: '' }
    nextId.current += 1
    setDestinations((current) => [...current, destination])
    setConfirmed(null)
    setErrors((current) => (current.form ? { ...current, form: '' } : current))
    requestAnimationFrame(() => {
      document.getElementById(`${destination.id}-input`)?.focus()
    })
  }

  const removeDestination = (id) => {
    setDestinations((current) => current.filter((destination) => destination.id !== id))
    setConfirmed(null)
    setErrors((current) => {
      const nextDestinations = { ...current.destinations }
      delete nextDestinations[id]
      return { ...current, destinations: nextDestinations, form: '' }
    })
  }

  const clearAll = () => {
    setPerson({ ...profileDefaults, gender: '' })
    setStart('')
    setDestinations([{ id: `stop-${nextId.current}`, value: '' }])
    nextId.current += 1
    setErrors({ name: '', start: '', destinations: {}, form: '' })
    setConfirmed(null)
    document.getElementById('planner-person-name')?.focus()
  }

  const handleSubmit = (event) => {
    event.preventDefault()

    const destinationErrors = {}
    destinations.forEach((destination, index) => {
      if (!destination.value.trim()) {
        destinationErrors[destination.id] = `Destination ${index + 1} is required.`
      }
    })

    const nextErrors = {
      name: person.name.trim() ? '' : EMPTY_NAME_ERROR,
      start: start.trim() ? '' : EMPTY_START_ERROR,
      destinations: destinationErrors,
      form:
        destinations.length === 0 ? 'Add at least one destination before continuing.' : '',
    }

    setErrors(nextErrors)

    if (nextErrors.name) {
      document.getElementById('planner-person-name')?.focus()
      return
    }

    if (nextErrors.start) {
      document.getElementById('planner-start-input')?.focus()
      return
    }

    const firstMissing = destinations.find((destination) => destinationErrors[destination.id])
    if (firstMissing) {
      document.getElementById(`${firstMissing.id}-input`)?.focus()
      return
    }

    if (nextErrors.form) {
      addButtonRef.current?.focus()
      return
    }

    setConfirmed({
      person: person.name.trim(),
      start: start.trim(),
      stops: destinations.map((destination) => destination.value.trim()),
    })
  }

  const stopLabel = destinations.length === 1 ? 'destination' : 'destinations'

  return (
    <div className="planner">
      <aside className="planner__sidebar">
        <Link className="planner__brand" to="/dashboard" aria-label="Intelligent Route Finder dashboard">
          <Logo />
        </Link>

        <nav className="planner__nav" aria-label="Main navigation">
          <Link className="planner__nav-item" to="/dashboard">
            <DashboardIcon />
            <span>Dashboard</span>
          </Link>
          <Link className="planner__nav-item planner__nav-item--active" to="/planner" aria-current="page">
            <RouteIcon />
            <span>Plan a Journey</span>
          </Link>
          <Link className="planner__nav-item" to="/profile">
            <UserIcon />
            <span>Profile</span>
          </Link>
          <button type="button" className="planner__nav-item planner__nav-item--soon" disabled>
            <StackIcon />
            <span>My Routes</span>
            <span className="planner__nav-tag">Soon</span>
          </button>
          <button type="button" className="planner__nav-item" onClick={signOut}>
            <LogoutIcon />
            <span>Logout</span>
          </button>
        </nav>

        <div className="planner__side-foot">
          <SidebarArt />
          <p className="planner__tagline">Plan Smart. Deliver Faster.</p>
        </div>
      </aside>

      <div className="planner__body">
        <header className="planner__topbar">
          <p className="planner__topbar-label">
            <span className="planner__topbar-dot" aria-hidden="true" />
            Delivery operations
          </p>

          <div className="planner__account">
            <span className="planner__account-icon" aria-hidden="true">
              {initial}
            </span>
            <span className="planner__account-copy">
              <span className="planner__account-greeting">
                Hello{firstName ? `, ${firstName}` : ''}!
              </span>
              <span className="planner__account-email">{user?.email}</span>
            </span>
          </div>
        </header>

        <main className="planner__main">
          <section className="planner__hero" aria-labelledby="planner-title">
            <div className="planner__hero-copy">
              <h1 className="planner__title" id="planner-title">
                Plan Your <span className="planner__title-accent">Journey</span>
              </h1>
              <p className="planner__subtitle">
                Plan deliveries across multiple locations with ease.
              </p>
              <p className="planner__hero-note">
                Add a driver, set the starting point and list every stop in the order you
                want to visit them.
              </p>
            </div>

            <div className="planner__hero-visual">
              <JourneyArt />
            </div>
          </section>

          <form className="planner__form" onSubmit={handleSubmit} noValidate>
            <section className="planner__card" aria-labelledby="person-title">
              <header className="planner__card-head">
                <span className="planner__head-icon" aria-hidden="true">
                  <UserIcon />
                </span>
                <div className="planner__head-copy">
                  <h2 className="planner__card-title" id="person-title">
                    Delivery Person Details
                  </h2>
                  <p className="planner__card-sub">
                    Who is carrying this route today?
                  </p>
                </div>
              </header>

              <div className="planner__person-grid">
                <FormField
                  id="planner-person-name"
                  label={
                    <span>
                      Delivery Person Name <span className="planner__req">*</span>
                    </span>
                  }
                  name="personName"
                  placeholder="e.g. Alex Morgan"
                  autoComplete="off"
                  icon={<UserIcon />}
                  aria-required="true"
                  value={person.name}
                  onChange={(event) => updatePerson('name', event.target.value)}
                  error={errors.name}
                />

                <div className="field">
                  <div className="field__head">
                    <label className="field__label" htmlFor="planner-person-gender">
                      Gender <span className="planner__opt">(Optional)</span>
                    </label>
                  </div>
                  <div className="field__control">
                    <select
                      id="planner-person-gender"
                      name="personGender"
                      className="field__input planner__select"
                      value={person.gender}
                      onChange={(event) => updatePerson('gender', event.target.value)}
                    >
                      <option value="">Select gender</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                      <option value="undisclosed">Prefer not to say</option>
                    </select>
                    <span className="planner__select-caret" aria-hidden="true">
                      <ChevronIcon />
                    </span>
                  </div>
                </div>

                <FormField
                  id="planner-person-contact"
                  label={
                    <span>
                      Contact Number <span className="planner__opt">(Optional)</span>
                    </span>
                  }
                  type="tel"
                  name="personContact"
                  placeholder="e.g. +1 555 018 2244"
                  autoComplete="tel"
                  icon={<PhoneIcon />}
                  value={person.contact}
                  onChange={(event) => updatePerson('contact', event.target.value)}
                />
              </div>

              <p className="planner__profile-note">
                Prefilled from your profile. Changes here apply to this trip only —{' '}
                <Link to="/profile">edit profile</Link>.
              </p>
            </section>

            <section className="planner__card planner__card--journey" aria-labelledby="journey-title">
              <header className="planner__card-head planner__card-head--gold">
                <span className="planner__head-icon planner__head-icon--dark" aria-hidden="true">
                  <RouteIcon />
                </span>
                <div className="planner__head-copy">
                  <h2 className="planner__card-title" id="journey-title">
                    Journey Details
                  </h2>
                  <p className="planner__card-sub planner__card-sub--dark">
                    Starting location and every delivery stop.
                  </p>
                </div>
                <span className="planner__badge" aria-live="polite">
                  <strong>{destinations.length}</strong>
                  <span>Total {stopLabel}</span>
                </span>
              </header>

              <div className="planner__card-body">
                {errors.form && (
                  <p className="planner__form-error" role="alert">
                    {errors.form}
                  </p>
                )}

                <div className="planner__start">
                  <FormField
                    id="planner-start-input"
                    label={
                      <span>
                        Starting Location <span className="planner__req">*</span>
                      </span>
                    }
                    name="start"
                    placeholder="e.g. Central Depot, 4th Avenue"
                    autoComplete="off"
                    icon={<StartPinIcon />}
                    aria-required="true"
                    value={start}
                    onChange={(event) => updateStart(event.target.value)}
                    error={errors.start}
                  />
                </div>

                <ul className="planner__stops">
                  {destinations.map((destination, index) => (
                    <li className="planner__stop" key={destination.id}>
                      <span className="planner__stop-num" aria-hidden="true">
                        {index + 1}
                      </span>
                      <FormField
                        id={`${destination.id}-input`}
                        label={
                          <span>
                            Destination {index + 1} <span className="planner__req">*</span>
                          </span>
                        }
                        name={`destination-${index + 1}`}
                        placeholder="e.g. Harbour Point Market"
                        autoComplete="off"
                        icon={<PinIcon />}
                        aria-required="true"
                        value={destination.value}
                        onChange={(event) =>
                          updateDestination(destination.id, event.target.value)
                        }
                        error={errors.destinations[destination.id]}
                        action={
                          <button
                            type="button"
                            className="planner__remove"
                            onClick={() => removeDestination(destination.id)}
                            aria-label={`Remove destination ${index + 1}`}
                          >
                            <TrashIcon />
                            Remove
                          </button>
                        }
                      />
                    </li>
                  ))}
                </ul>

                {destinations.length === 0 && (
                  <p className="planner__empty">
                    No destinations added yet. Use “Add Destination” to enter your first
                    stop.
                  </p>
                )}

                <div className="planner__add-row">
                  <button
                    type="button"
                    className="planner__add"
                    onClick={addDestination}
                    ref={addButtonRef}
                  >
                    <PlusIcon />
                    Add Destination
                  </button>
                  <span className="planner__add-hint">
                    Stops keep the order you add them in.
                  </span>
                </div>

                <div className="planner__actions">
                  <p className="planner__total">
                    <strong>{destinations.length}</strong> {stopLabel} in this journey
                  </p>

                  <div className="planner__buttons">
                    <button type="button" className="planner__clear" onClick={clearAll}>
                      Clear All
                    </button>
                    <button type="submit" className="planner__continue">
                      Continue
                      <ArrowIcon />
                    </button>
                  </div>
                </div>

                {confirmed && (
                  <div className="planner__confirm" role="status">
                    <span className="planner__confirm-icon" aria-hidden="true">
                      <CheckIcon />
                    </span>
                    <div className="planner__confirm-copy">
                      <h3>Journey details confirmed</h3>
                      <p>
                        <strong>{confirmed.person}</strong> will start at{' '}
                        <strong>{confirmed.start}</strong> with{' '}
                        <strong>
                          {confirmed.stops.length}{' '}
                          {confirmed.stops.length === 1 ? 'destination' : 'destinations'}
                        </strong>
                        . Route calculation and optimisation arrive in the next milestone.
                      </p>
                      <button
                        type="button"
                        className="planner__confirm-edit"
                        onClick={() => setConfirmed(null)}
                      >
                        Edit journey details
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </form>

          <section className="planner__summary" aria-labelledby="summary-title">
            <div className="planner__summary-copy">
              <h2 className="planner__summary-title" id="summary-title">
                Journey Summary
              </h2>
              <p className="planner__summary-sub">
                A quick look at the route you have put together.
              </p>

              <dl className="planner__summary-grid">
                <div className="planner__summary-item">
                  <dt>Delivery Person Name</dt>
                  <dd className={person.name.trim() ? '' : 'planner__summary-value--muted'}>
                    {person.name.trim() || 'Not set yet'}
                  </dd>
                </div>
                <div className="planner__summary-item">
                  <dt>Starting Location</dt>
                  <dd className={start.trim() ? '' : 'planner__summary-value--muted'}>
                    {start.trim() || 'Not set yet'}
                  </dd>
                </div>
                <div className="planner__summary-item">
                  <dt>Total Destinations</dt>
                  <dd>
                    <span className="planner__summary-count">{destinations.length}</span>
                    <span className="planner__summary-unit">{stopLabel}</span>
                  </dd>
                </div>
              </dl>
            </div>

            <SummaryArt />
          </section>
        </main>
      </div>
    </div>
  )
}
