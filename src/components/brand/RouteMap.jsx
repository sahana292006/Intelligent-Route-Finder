import './RouteMap.css'

const STOPS = [
  [238, 204],
  [330, 226],
  [398, 146],
  [492, 172],
]

const ROUTE =
  'M150 250Q196 230 238 204Q286 214 330 226Q362 184 398 146Q446 158 492 172Q542 130 590 96'

/**
 * Illustrative route optimisation map for the brand panel.
 * An unsequenced route sits against a sequenced one. Sample values only.
 */
export default function RouteMap() {
  return (
    <div className="route-map">
      <svg
        className="route-map__canvas"
        viewBox="0 0 720 340"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="irf-map-paper" x1="0" y1="0" x2="720" y2="340" gradientUnits="userSpaceOnUse">
            <stop stopColor="#F2EAD8" />
            <stop offset="0.55" stopColor="#EDE2CC" />
            <stop offset="1" stopColor="#E6D9C1" />
          </linearGradient>

          <pattern id="irf-map-grid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M36 0H0v36" stroke="#221E19" strokeOpacity="0.05" strokeWidth="1" />
          </pattern>

          <filter id="irf-map-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>

        <rect width="720" height="340" fill="url(#irf-map-paper)" />
        <rect width="720" height="340" fill="url(#irf-map-grid)" />

        {/* Blocks */}
        <g fill="#221E19" fillOpacity="0.04" stroke="#221E19" strokeOpacity="0.06" strokeWidth="1">
          <rect x="52" y="52" width="82" height="46" rx="4" />
          <rect x="256" y="40" width="94" height="40" rx="4" />
          <rect x="474" y="34" width="104" height="44" rx="4" />
          <rect x="56" y="212" width="86" height="52" rx="4" />
          <rect x="196" y="246" width="100" height="54" rx="4" />
          <rect x="336" y="238" width="80" height="46" rx="4" />
          <rect x="454" y="218" width="96" height="54" rx="4" />
        </g>

        {/* Green belt */}
        <path
          d="M-20 306C104 276 168 302 262 282S420 242 502 262"
          stroke="#7D8C70"
          strokeOpacity="0.18"
          strokeWidth="38"
          strokeLinecap="round"
        />

        {/* Arterial roads */}
        <g strokeLinecap="round">
          <g stroke="#D6C7AC" strokeWidth="15">
            <path d="M-20 124C120 108 200 144 330 130S540 100 740 118" />
            <path d="M-20 256C140 240 220 276 360 260S560 226 740 244" />
            <path d="M216 -20C230 80 202 180 224 360" />
            <path d="M430 -20C414 80 448 180 426 360" />
          </g>
          <g stroke="#2B2721" strokeOpacity="0.17" strokeWidth="7">
            <path d="M-20 124C120 108 200 144 330 130S540 100 740 118" />
            <path d="M-20 256C140 240 220 276 360 260S560 226 740 244" />
            <path d="M216 -20C230 80 202 180 224 360" />
            <path d="M430 -20C414 80 448 180 426 360" />
          </g>
          <g stroke="#F7F1E3" strokeOpacity="0.6" strokeWidth="1">
            <path d="M-20 124C120 108 200 144 330 130S540 100 740 118" />
            <path d="M-20 256C140 240 220 276 360 260S560 226 740 244" />
            <path d="M216 -20C230 80 202 180 224 360" />
            <path d="M430 -20C414 80 448 180 426 360" />
          </g>
        </g>

        {/* Secondary streets */}
        <g stroke="#2B2721" strokeOpacity="0.11" strokeWidth="2.2" strokeLinecap="round">
          <path d="M-20 64H740" />
          <path d="M-20 184H740" />
          <path d="M-20 304H740" />
          <path d="M112 -20V360" />
          <path d="M322 -20V360" />
          <path d="M540 -20V360" />
        </g>

        {/* Original route */}
        <path
          d="M150 250 330 226 238 204 492 172 398 146 590 96"
          stroke="#2B2721"
          strokeOpacity="0.32"
          strokeWidth="1.6"
          strokeDasharray="5 6"
          strokeLinejoin="round"
        />

        {/* Optimized route */}
        <path
          d={ROUTE}
          stroke="#C06B32"
          strokeOpacity="0.28"
          strokeWidth="12"
          strokeLinecap="round"
          filter="url(#irf-map-glow)"
        />
        <path d={ROUTE} stroke="#A9551F" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path
          className="route-map__flow"
          d={ROUTE}
          stroke="#F7E9D8"
          strokeOpacity="0.85"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeDasharray="2 30"
        />

        {/* Direction of travel */}
        <g stroke="#7C3B14" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-4.2 -3.2 0 0-4.2 3.2" transform="translate(196 221) rotate(-25)" />
          <path d="M-4.2 -3.2 0 0-4.2 3.2" transform="translate(364 184) rotate(-60)" />
          <path d="M-4.2 -3.2 0 0-4.2 3.2" transform="translate(542 130) rotate(-38)" />
        </g>

        {/* Depot */}
        <circle className="route-map__pulse" cx="150" cy="250" r="9.5" stroke="#A9551F" strokeOpacity="0.4" strokeWidth="1.2" />
        <circle cx="150" cy="250" r="5.6" fill="#F2EAD8" stroke="#A9551F" strokeWidth="2" />
        <circle cx="150" cy="250" r="2" fill="#A9551F" />
        <g transform="translate(150 270)">
          <rect x="-27" y="0" width="54" height="15" rx="3" fill="#F8F2E6" fillOpacity="0.9" />
          <text
            x="0"
            y="10.6"
            textAnchor="middle"
            fontSize="7"
            letterSpacing="1.1"
            fill="#6D6457"
            fontFamily="Manrope, sans-serif"
          >
            DEPOT 01
          </text>
        </g>

        {/* Delivery stops */}
        {STOPS.map(([cx, cy]) => (
          <g key={`${cx}-${cy}`} transform={`translate(${cx} ${cy})`}>
            <path
              d="M0 7.4C0 7.4-5.2 2.4-5.2-1.6a5.2 5.2 0 1 1 10.4 0C5.2 2.4 0 7.4 0 7.4Z"
              fill="#F8F2E6"
              stroke="#2B2721"
              strokeOpacity="0.55"
              strokeWidth="1.1"
            />
            <circle cy="-1.7" r="1.7" fill="#2B2721" />
          </g>
        ))}

        {/* Destination */}
        <g transform="translate(590 96)">
          <circle cy="-5" r="18" fill="#C06B32" fillOpacity="0.16" />
          <path
            d="M0 12C0 12-9.6 2.8-9.6-5.3a9.6 9.6 0 1 1 19.2 0C9.6 2.8 0 12 0 12Z"
            fill="#A9551F"
          />
          <circle cy="-5.7" r="3.4" fill="#F8F2E6" />
        </g>

        {/* Map labels */}
        <g fill="#2B2721" fillOpacity="0.42" fontFamily="Manrope, sans-serif" fontSize="7.5" letterSpacing="2">
          <text x="592" y="234">NORTHGATE</text>
          <text x="58" y="164">WHARF</text>
        </g>
      </svg>

      <span className="route-map__grain" aria-hidden="true" />

      <div className="route-map__legend">
        <span className="route-map__legend-item">
          <i className="route-map__swatch" aria-hidden="true" />
          Optimized
        </span>
        <span className="route-map__legend-item">
          <i className="route-map__swatch route-map__swatch--original" aria-hidden="true" />
          Original
        </span>
      </div>

      <div className="route-map__summary">
        <p className="route-map__summary-title">
          <span className="route-map__summary-dot" aria-hidden="true" />
          Route optimized
          <svg viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path
              d="M2.6 7.4 5.6 10.4 11.4 4.2"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </p>
        <dl className="route-map__stats">
          <div className="route-map__stat">
            <dt className="route-map__stat-label">Delivery stops</dt>
            <dd className="route-map__stat-value">5</dd>
          </div>
          <div className="route-map__stat route-map__stat--accent">
            <dt className="route-map__stat-label">Less distance</dt>
            <dd className="route-map__stat-value route-map__stat-value--orange">18%</dd>
          </div>
        </dl>
      </div>
    </div>
  )
}
