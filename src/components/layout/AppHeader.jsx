import { Link } from 'react-router-dom'
import Logo from '../brand/Logo'
import { useAuth } from '../../context/AuthContext'
import './appHeader.css'

/**
 * Shared signed-in top bar: brand, optional page navigation, account and sign out.
 * Used by the dashboard and the route planner so both pages stay consistent.
 */
export default function AppHeader({ children }) {
  const { user, signOut } = useAuth()

  const fullName = user?.fullName?.trim() ?? ''
  const initial = (fullName[0] || user?.email?.[0] || 'T').toUpperCase()

  return (
    <header className="app-bar">
      <Link
        className="app-bar__brand"
        to="/dashboard"
        aria-label="Intelligent Route Finder dashboard"
      >
        <Logo compact />
      </Link>

      <div className="app-bar__nav">
        {children}
        <Link className="app-bar__link" to="/profile">
          Profile
        </Link>
      </div>

      <div className="app-bar__account">
        <span className="app-bar__avatar" aria-hidden="true">
          {initial}
        </span>
        <span className="app-bar__identity">
          <span className="app-bar__name">{fullName || 'Traveller'}</span>
          <span className="app-bar__email">{user?.email}</span>
        </span>
        <button type="button" className="app-bar__signout" onClick={signOut}>
          Sign out
        </button>
      </div>
    </header>
  )
}
