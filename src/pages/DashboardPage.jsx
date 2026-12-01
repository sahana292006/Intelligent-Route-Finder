import Logo from '../components/brand/Logo'
import Button from '../components/ui/Button'
import { useAuth } from '../context/AuthContext'
import './DashboardPage.css'

/**
 * Placeholder destination for successful authentication.
 * The real dashboard is built in Milestone 2.
 */
export default function DashboardPage() {
  const { user, signOut } = useAuth()
  const firstName = user?.fullName?.split(' ')[0] ?? 'traveller'

  return (
    <div className="dashboard">
      <header className="dashboard__bar">
        <Logo compact />
        <div className="dashboard__account">
          <span className="dashboard__email">{user?.email}</span>
          <button type="button" className="dashboard__signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <main className="dashboard__main">
        <p className="dashboard__eyebrow">Milestone 2 preview</p>
        <h1 className="dashboard__title">
          Welcome back, {firstName}.
          <br />
          Plan your next journey smartly.
        </h1>
        <p className="dashboard__text">
          You are signed in and this route is protected. Journey planning, recent journeys and
          route optimisation arrive in the next milestone.
        </p>
        <div className="dashboard__actions">
          <Button type="button" disabled>
            Plan a Journey
          </Button>
          <span className="dashboard__soon">Coming in Milestone 2</span>
        </div>
      </main>
    </div>
  )
}
