import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import PageLoader from '../components/ui/PageLoader'

/** Keeps signed-in users away from login/registration. */
export default function GuestRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <PageLoader label="Checking your session" />

  if (status === 'authenticated') {
    return <Navigate to="/dashboard" replace />
  }

  return <Outlet />
}
