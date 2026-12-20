import Logo from '../brand/Logo'
import RouteMap from '../brand/RouteMap'
import './AuthLayout.css'

/**
 * Shared shell for the login and registration pages.
 * One continuous warm field: the route illustration and the form share the same surface.
 */
export default function AuthLayout({ variant, children }) {
  return (
    <div className={`auth${variant ? ` auth--${variant}` : ''}`}>
      <div className="auth__inner">
        <header className="auth__top">
          <Logo />
          <p className="auth__top-note">Multi-stop route optimization</p>
        </header>

        <div className="auth__grid">
          <main className="auth__panel">
            <div className="auth__panel-inner">
              {children}
              <p className="auth__copyright">© 2026 Intelligent Route Finder</p>
            </div>
          </main>

          <section className="auth__story" aria-label="Route optimization">
            <div className="auth__story-copy">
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
          </section>
        </div>
      </div>
    </div>
  )
}
