import './Logo.css'

/**
 * Brand lockup: a route running from its origin into an arrow that points at a
 * destination pin, set on a warm orange tile. Reads as navigation + optimisation,
 * and stays legible on both the cream auth field and the espresso dashboard bar.
 */
export default function Logo({ compact = false }) {
  return (
    <span className={`logo${compact ? ' logo--compact' : ''}`}>
      <span className="logo__mark" aria-hidden="true">
        <svg viewBox="0 0 44 44" fill="none">
          <defs>
            <linearGradient
              id="irf-mark-tile"
              x1="8"
              y1="2"
              x2="38"
              y2="42"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#FF9A2E" />
              <stop offset="0.5" stopColor="#F06A00" />
              <stop offset="1" stopColor="#D45300" />
            </linearGradient>
            <linearGradient
              id="irf-mark-route"
              x1="10"
              y1="34"
              x2="27"
              y2="22"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#FFEFC4" />
              <stop offset="1" stopColor="#FFC247" />
            </linearGradient>
          </defs>

          <rect x="1" y="1" width="42" height="42" rx="12.5" fill="url(#irf-mark-tile)" />
          <rect
            x="1"
            y="1"
            width="42"
            height="42"
            rx="12.5"
            stroke="#FFF3D8"
            strokeOpacity="0.34"
          />
          {/* Soft light across the top-left of the tile */}
          <path
            d="M1 13A12 12 0 0 1 13 1h16C19.5 6.5 11 11.5 1 16.5Z"
            fill="#FFF7E4"
            fillOpacity="0.18"
          />

          {/* Route: origin, waypoint, then the direction of travel */}
          <path
            d="M9.6 34.6C14.6 33.8 14.6 27.8 19.4 25.4C20.6 24.8 21.7 24.4 22.6 24.2"
            stroke="url(#irf-mark-route)"
            strokeWidth="2.7"
            strokeLinecap="round"
          />
          <path d="M0-3 3.6 0 0 3Z" transform="translate(22 24.2) rotate(6)" fill="#FFC247" />
          <circle cx="9.6" cy="34.6" r="2.7" fill="#FFF3D8" />
          <circle cx="9.6" cy="34.6" r="1.1" fill="#DC5600" />
          <circle cx="16.6" cy="29.1" r="1.6" fill="#FFEFC4" />

          {/* Destination pin */}
          <g transform="translate(31.4 25.2)">
            <path
              d="M0 0C0 0-6.8-6.4-6.8-11.5a6.8 6.8 0 1 1 13.6 0C6.8-6.4 0 0 0 0Z"
              fill="#FFF6E2"
            />
            <circle cy="-11.7" r="2.6" fill="#D45300" />
          </g>
        </svg>
      </span>
      <span className="logo__text">
        <span className="logo__name">Intelligent Route Finder</span>
        {!compact && <span className="logo__sub">Route intelligence</span>}
      </span>
    </span>
  )
}
