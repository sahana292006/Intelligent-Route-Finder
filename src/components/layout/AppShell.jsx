import { Link, useNavigate } from 'react-router-dom'
import Logo from '../brand/Logo'
import {
  DashboardIcon,
  LogoutIcon,
  RouteIcon,
  StackIcon,
  UserIcon,
} from '../icons'
import { useAuth } from '../../context/AuthContext'
import './AppShell.css'

/**
 * Warm chocolate sidebar plus a slim top bar, shared by every signed-in screen
 * so navigating between them never feels like a different app.
 */
export default function AppShell({ active = 'planner', topbar = true, children }) {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const firstName = user?.fullName?.trim().split(' ')[0] || ''
  const initial = (firstName[0] || user?.email?.[0] || 'D').toUpperCase()

  const navItem = (key, label, Icon, to) => (
    <Link
      className={`shell__nav-item${active === key ? ' shell__nav-item--active' : ''}`}
      to={to}
      aria-label={label}
      title={label}
      aria-current={active === key ? 'page' : undefined}
    >
      <Icon />
      <span>{label}</span>
    </Link>
  )

  return (
    <div className="shell">
      <aside className="shell__sidebar">
        <Link className="shell__brand" to="/dashboard" aria-label="Intelligent Route Finder dashboard">
          <Logo compact />
        </Link>

        <nav className="shell__nav" aria-label="Main navigation">
          {navItem('dashboard', 'Dashboard', DashboardIcon, '/dashboard')}
          {navItem('planner', 'Plan a Journey', RouteIcon, '/planner')}

          {navItem('routes', 'My Routes', StackIcon, '/routes')}

          {navItem('profile', 'Profile', UserIcon, '/profile')}

          <button
            type="button"
            className="shell__nav-item"
            onClick={() => {
              signOut()
              navigate('/login', { replace: true })
            }}
            aria-label="Logout"
            title="Logout"
          >
            <LogoutIcon />
            <span>Logout</span>
          </button>
        </nav>

        <div className="shell__foot">
          <p className="shell__tagline">
            Plan Smart.
            <br />
            Deliver Faster.
          </p>
          <div className="shell__route-pulse" aria-hidden="true">
            <svg viewBox="0 0 160 46" className="shell__route-pulse__svg" focusable="false">
              <path
                className="shell__route-pulse__path"
                d="M4 40 C 34 34, 18 20, 56 18 S 104 30, 132 12"
                fill="none"
              />
              <g transform="translate(132 12)">
                <circle className="shell__route-pulse__halo" r="6" fill="#f5b82e" opacity="0.24">
                  {!reducedMotion && (
                    <>
                      <animate attributeName="r" values="6;12;6" dur="2.8s" repeatCount="indefinite" />
                      <animate attributeName="opacity" values="0.24;0;0.24" dur="2.8s" repeatCount="indefinite" />
                    </>
                  )}
                </circle>
                <path
                  d="M0 -7 C -5 -7, -7 -2, -7 3 C -7 8, 0 14, 0 14 C 0 14, 7 8, 7 3 C 7 -2, 5 -7, 0 -7 Z"
                  fill="#ffcf6a"
                />
                <circle cy="-2" r="2" fill="#2c1503" />
              </g>
              <g>
                <path
                  d="M0 -5 C -4 -5, -5.5 -1.5, -5.5 2 C -5.5 5.5, 0 10, 0 10 C 0 10, 5.5 5.5, 5.5 2 C 5.5 -1.5, 4 -5, 0 -5 Z"
                  fill="#f28c18"
                />
                <circle cy="-1.6" r="1.5" fill="#fff6e2" />
                {!reducedMotion && (
                  <animateMotion
                    dur="6s"
                    repeatCount="indefinite"
                    path="M4 40 C 34 34, 18 20, 56 18 S 104 30, 132 12"
                  />
                )}
              </g>
            </svg>
          </div>
        </div>
      </aside>

      <div className="shell__body">
        {topbar && (
          <header className="shell__topbar">
            <Link className="shell__account" to="/profile" aria-label="Open your profile">
              <span className="shell__avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="shell__account-copy">
                <span className="shell__greeting">Hello{firstName ? `, ${firstName}` : ''}</span>
                <span className="shell__email">{user?.email}</span>
              </span>
              <svg className="shell__chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="m4 6.2 4 4 4-4"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
          </header>
        )}

        <main className="shell__main">{children}</main>
      </div>
    </div>
  )
}
