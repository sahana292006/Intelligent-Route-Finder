import { Navigate, Route, Routes } from 'react-router-dom'
import GuestRoute from './routes/GuestRoute'
import ProtectedRoute from './routes/ProtectedRoute'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import DashboardPage from './pages/DashboardPage'
import RoutePlannerPage from './pages/RoutePlannerPage'
import RouteMapPage from './pages/RouteMapPage'
import MyRoutesPage from './pages/MyRoutesPage'
import ProfilePage from './pages/ProfilePage'
import SharedRoutePage from './pages/SharedRoutePage'

export default function App() {
  return (
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/planner" element={<RoutePlannerPage />} />
        <Route path="/planner/route" element={<RouteMapPage />} />
        <Route path="/routes" element={<MyRoutesPage />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>

      {/* A shared route is public and read-only: no sign-in is needed. */}
      <Route path="/shared/:token" element={<SharedRoutePage />} />

      <Route path="/" element={<Navigate to="/register" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
