import './Logo.css'

/** Brand lockup: a location pin closing a routed path, plus the application name. */
export default function Logo({ compact = false }) {
  return (
    <span className={`logo${compact ? ' logo--compact' : ''}`}>
      <span className="logo__mark" aria-hidden="true">
        <svg viewBox="0 0 36 36" fill="none">
          {/* Routed path: depot, waypoint, destination */}
          <path
            d="M7.5 28.5c5 0 5.9-5.5 9-7.3 2.2-1.3 4.6-1.9 7.1-2.2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeOpacity="0.9"
          />
          <circle cx="12.7" cy="25.4" r="1.8" fill="var(--sage)" />
          <circle cx="7.5" cy="28.5" r="2.6" fill="var(--orange)" />
          <circle cx="7.5" cy="28.5" r="4.9" stroke="var(--orange)" strokeOpacity="0.32" strokeWidth="1" />

          {/* Direction of travel */}
          <g transform="translate(20.7 19.9) rotate(-18)">
            <path
              d="M-2.9 -2.6 0 0-2.9 2.6"
              stroke="var(--orange)"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* Destination pin */}
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M23.6 19c-3.6-4.4-5.3-7.1-5.3-9.5a5.3 5.3 0 1 1 10.6 0c0 2.4-1.7 5.1-5.3 9.5Zm0-7.4a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2Z"
            fill="var(--orange)"
          />
        </svg>
      </span>
      <span className="logo__text">
        <span className="logo__name">Intelligent Route Finder</span>
        {!compact && <span className="logo__sub">Route intelligence</span>}
      </span>
    </span>
  )
}
