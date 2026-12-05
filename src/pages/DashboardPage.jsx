import { useState } from 'react'
import Logo from '../components/brand/Logo'
import { useAuth } from '../context/AuthContext'
import './DashboardPage.css'

const JOURNEYS = [
  {
    id: 'central-northgate',
    status: 'Completed',
    tone: 'done',
    from: 'Central Depot',
    to: 'Northgate Market',
    distance: '12.5 km',
    duration: '28 min',
    stops: '4 stops',
    when: 'Today · 09:20',
  },
  {
    id: 'riverside-elm',
    status: 'In progress',
    tone: 'live',
    from: 'Riverside Hub',
    to: 'Elm Street',
    distance: '8.2 km',
    duration: '19 min',
    stops: '3 stops',
    when: 'Today · 11:05',
  },
  {
    id: 'oldtown-harbour',
    status: 'Scheduled',
    tone: 'next',
    from: 'Old Town',
    to: 'Harbour Point',
    distance: '16.4 km',
    duration: '34 min',
    stops: '5 stops',
    when: 'Tomorrow · 08:00',
  },
]

const STATS = [
  { label: 'Routes this week', value: '24' },
  { label: 'Distance optimised', value: '186 km' },
  { label: 'Time saved', value: '3h 40m' },
]

function PinIcon({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21.4s7.4-6.6 7.4-12A7.4 7.4 0 0 0 4.6 9.4c0 5.4 7.4 12 7.4 12Z"
        fill="currentColor"
      />
      <circle cx="12" cy="9.2" r="2.7" fill="#FFF8EB" />
    </svg>
  )
}

export default function DashboardPage() {
  const { user, signOut } = useAuth()
  const [plannerNote, setPlannerNote] = useState(false)

  const fullName = user?.fullName?.trim() ?? ''
  const firstName = fullName.split(' ')[0] || 'traveller'
  const initial = (fullName[0] || 'T').toUpperCase()

  return (
    <div className="dash">
      <header className="dash__bar">
        <Logo compact />

        <div className="dash__account">
          <span className="dash__avatar" aria-hidden="true">
            {initial}
          </span>
          <span className="dash__identity">
            <span className="dash__name">{fullName || 'Traveller'}</span>
            <span className="dash__email">{user?.email}</span>
          </span>
          <button type="button" className="dash__signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <main className="dash__main">
        <section className="hero" aria-labelledby="welcome-title">
          <div className="hero__copy">
            <p className="hero__eyebrow">
              <PinIcon className="hero__eyebrow-icon" />
              Route intelligence
            </p>

            <h1 className="hero__title" id="welcome-title">
              Welcome Back, {firstName}!
            </h1>
            <p className="hero__subtitle">Plan your next journey smartly.</p>
            <p className="hero__support">
              Every stop in the right order, every mile accounted for.
            </p>

            <div className="hero__actions">
              <button
                type="button"
                className="hero__cta"
                onClick={() => setPlannerNote(true)}
              >
                Plan a Journey
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path
                    d="M4 10h11M11.2 5.6 15.6 10l-4.4 4.4"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>

            {plannerNote && (
              <p className="hero__note" role="status">
                Journey planning opens in the next release. Your recent routes are ready below.
              </p>
            )}

            <div className="hero__stats">
              {STATS.map((stat) => (
                <div className="hero__stat" key={stat.label}>
                  <span className="hero__stat-value">{stat.value}</span>
                  <span className="hero__stat-label">{stat.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="hero__visual">
            <svg
              className="hero__map"
              viewBox="0 0 440 320"
              fill="none"
              aria-hidden="true"
              focusable="false"
            >
              <circle cx="344" cy="84" r="128" fill="#FFF8EB" fillOpacity="0.09" />
              <circle cx="70" cy="252" r="96" fill="#FFF8EB" fillOpacity="0.07" />

              <path
                d="M52 244 L52 158 L176 158 L176 82 L312 82 L312 176 L386 176"
                stroke="#FFF8EB"
                strokeOpacity="0.3"
                strokeWidth="17"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M52 244 L52 158 L176 158 L176 82 L312 82 L312 176 L386 176"
                stroke="#FFF8EB"
                strokeOpacity="0.88"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="0.6 13"
              />

              <circle cx="52" cy="244" r="7" fill="#FFF8EB" />
              <circle cx="52" cy="244" r="3" fill="#E5A000" />

              <g transform="translate(176 82)">
                <path
                  d="M0 0C0 0-11-9.9-11-17.6a11 11 0 1 1 22 0C11-9.9 0 0 0 0Z"
                  fill="#FFF8EB"
                />
                <circle cy="-17.6" r="4.1" fill="#F47721" />
              </g>

              <circle
                className="hero__pulse"
                cx="386"
                cy="155"
                r="14"
                fill="#FFF3D8"
                fillOpacity="0.35"
              />
              <g transform="translate(386 176)">
                <path
                  d="M0 0C0 0-13-11.7-13-20.8A13 13 0 1 1 13-20.8C13-11.7 0 0 0 0Z"
                  fill="#FFF8EB"
                />
                <circle cy="-20.8" r="4.8" fill="#D94332" />
              </g>
            </svg>

            <div className="hero__found">
              <span className="hero__found-badge" aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none">
                  <path
                    d="m5 10.4 3.3 3.3L15 7"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="hero__found-text">
                <strong>Optimal Route Found</strong>
                <small>12.5 km · 28 min</small>
              </span>
            </div>
          </div>
        </section>

        <section className="recent" aria-labelledby="recent-title">
          <div className="recent__head">
            <div>
              <h2 className="recent__title" id="recent-title">
                Recent Journeys
              </h2>
              <p className="recent__sub">Pick up where your routes left off.</p>
            </div>
            <p className="recent__window">
              <span className="recent__dot" aria-hidden="true" />
              Last 7 days
            </p>
          </div>

          <ul className="recent__grid">
            {JOURNEYS.map((journey) => (
              <li key={journey.id}>
                <article className={`journey journey--${journey.tone}`}>
                  <header className="journey__head">
                    <span className="journey__status">
                      <span className="journey__status-dot" aria-hidden="true" />
                      {journey.status}
                    </span>
                    <span className="journey__when">{journey.when}</span>
                  </header>

                  <div className="journey__trace" aria-hidden="true">
                    <span className="journey__start" />
                    <span className="journey__rail" />
                    <PinIcon className="journey__pin" />
                  </div>

                  <h3
                    className="journey__title"
                    aria-label={`${journey.from} to ${journey.to}`}
                  >
                    {journey.from} <span aria-hidden="true">→</span> {journey.to}
                  </h3>

                  <p className="journey__meta">
                    <strong>{journey.distance}</strong>
                    <span>{journey.duration}</span>
                    <span>{journey.stops}</span>
                  </p>
                </article>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  )
}
