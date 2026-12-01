import Logo from '../brand/Logo'
import RouteMap from '../brand/RouteMap'
import './AuthLayout.css'

/**
 * Shared split-screen shell for the login and registration pages.
 * Left: warm paper brand panel with the route illustration. Right: the compact form.
 */
export default function AuthLayout({ children }) {
  return (
    <div className="auth">
      <aside className="auth__brand">
        <header className="auth__brand-head">
          <Logo />
        </header>

        <div className="auth__brand-main">
          <div className="auth__brand-copy">
            <p className="auth__eyebrow">Route optimization platform</p>
            <h2 className="auth__headline">
              Every Stop Smarter.
              <span>Every Journey Better.</span>
            </h2>
            <p className="auth__tagline">
              Sequence multi-stop deliveries, trim unnecessary mileage and keep every driver on
              the shortest sensible path.
            </p>
          </div>

          <RouteMap />

          <ul className="auth__features">
            <li>Multi-stop planning</li>
            <li>Live sequencing</li>
            <li>Fleet exports</li>
          </ul>
        </div>
      </aside>

      <main className="auth__panel">
        <div className="auth__panel-inner">
          <div className="auth__mobile-brand">
            <Logo />
            <p>Every Stop Smarter. Every Journey Better.</p>
          </div>
          {children}
          <p className="auth__copyright">© 2026 Intelligent Route Finder</p>
        </div>
      </main>
    </div>
  )
}
