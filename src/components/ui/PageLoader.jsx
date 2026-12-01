import Logo from '../brand/Logo'
import './ui.css'

/** Full-screen loading state used while a session is validated. */
export default function PageLoader({ label = 'Loading' }) {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <Logo compact />
      <span className="page-loader__bar" aria-hidden="true" />
      <span className="page-loader__label">{label}</span>
    </div>
  )
}
