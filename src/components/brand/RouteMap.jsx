import { useEffect, useRef, useState } from 'react'
import './RouteMap.css'

/* Route is an orthogonal polyline so the van passes exactly through every stop
   and the travelled length matches the path length. */
const ROUTE_POINTS = [
  [104, 366], // depot
  [104, 206], // stop 1
  [268, 206], // stop 2
  [268, 344], // stop 3
  [452, 344], // stop 4
  [452, 166], // stop 5 — destination
]

const DEPOT = ROUTE_POINTS[0]
const STOPS = ROUTE_POINTS.slice(1)

const ROUTE_D = ROUTE_POINTS.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(' ')

const STOP_DISTANCES = []
let travelled = 0
for (let i = 1; i < ROUTE_POINTS.length; i += 1) {
  const [px, py] = ROUTE_POINTS[i - 1]
  const [x, y] = ROUTE_POINTS[i]
  travelled += Math.hypot(x - px, y - py)
  STOP_DISTANCES.push(travelled)
}

/* City blocks laid out between the streets the route follows. */
const V_STREETS = [44, 104, 186, 268, 356, 452, 536, 620, 690]
const H_STREETS = [62, 140, 206, 274, 344, 402]

const BLOCKS = []
V_STREETS.slice(0, -1).forEach((x, i) => {
  H_STREETS.slice(0, -1).forEach((y, j) => {
    BLOCKS.push({
      key: `${i}-${j}`,
      x: x + 7,
      y: y + 7,
      w: V_STREETS[i + 1] - x - 14,
      h: H_STREETS[j + 1] - y - 14,
      tone: (i * 3 + j * 5) % 11 === 0 ? 'park' : (i * 7 + j * 2) % 13 === 0 ? 'gold' : 'block',
    })
  })
})

const MOVE_MS = 10500
const HOLD_MS = 1500
const FADE_OUT_MS = 550
const FADE_IN_MS = 550
const CYCLE_MS = MOVE_MS + HOLD_MS + FADE_OUT_MS + FADE_IN_MS

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

/**
 * Animated route optimisation map.
 * A van drives the optimised blue route while the line is drawn behind it,
 * stops pulse as they are approached, and the loop fades rather than jumping.
 */
export default function RouteMap() {
  const pathRef = useRef(null)
  const glowRef = useRef(null)
  const sceneRef = useRef(null)
  const vanRef = useRef(null)
  const [activeStop, setActiveStop] = useState(() =>
    prefersReducedMotion() ? STOPS.length - 1 : -1,
  )
  const activeRef = useRef(activeStop)

  useEffect(() => {
    const path = pathRef.current
    const glow = glowRef.current
    const scene = sceneRef.current
    const van = vanRef.current
    if (!path || !glow || !scene || !van) return undefined

    const total = path.getTotalLength()

    const applyDash = (progress) => {
      const offset = `${total * (1 - progress)}`
      path.style.strokeDasharray = `${total}`
      path.style.strokeDashoffset = offset
      glow.style.strokeDasharray = `${total}`
      glow.style.strokeDashoffset = offset
    }

    const origin = path.getPointAtLength(0)
    const originAhead = path.getPointAtLength(2)
    let angle = (Math.atan2(originAhead.y - origin.y, originAhead.x - origin.x) * 180) / Math.PI

    const placeVan = (distance, immediate = false) => {
      const point = path.getPointAtLength(distance)
      const ahead = path.getPointAtLength(Math.min(total, distance + 2))
      const behind = path.getPointAtLength(Math.max(0, distance - 2))
      const target = (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI
      // Unwrap the shortest turn so the van eases through corners instead of snapping.
      const diff = ((target - angle + 540) % 360) - 180
      angle += immediate ? diff : diff * 0.14
      van.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle})`)
    }

    // Paint the opening state immediately so the map is never blank before the first frame.
    applyDash(0)
    placeVan(0, true)
    scene.style.opacity = '1'

    if (prefersReducedMotion()) {
      applyDash(1)
      placeVan(total * 0.9, true)
      return undefined
    }

    let frame
    const startTime = performance.now()

    const tick = (now) => {
      const elapsed = (now - startTime) % CYCLE_MS
      let raw
      let alpha = 1

      if (elapsed < MOVE_MS) {
        raw = elapsed / MOVE_MS
      } else if (elapsed < MOVE_MS + HOLD_MS) {
        raw = 1
      } else if (elapsed < MOVE_MS + HOLD_MS + FADE_OUT_MS) {
        raw = 1
        alpha = 1 - (elapsed - MOVE_MS - HOLD_MS) / FADE_OUT_MS
      } else {
        raw = 0
        alpha = (elapsed - MOVE_MS - HOLD_MS - FADE_OUT_MS) / FADE_IN_MS
      }

      const eased = raw * raw * (3 - 2 * raw)
      const distance = eased * total

      applyDash(eased)
      placeVan(distance)
      scene.style.opacity = `${Math.max(0, Math.min(1, alpha))}`

      const reached = STOP_DISTANCES.filter((stop) => stop <= distance + 1).length
      const next = Math.min(reached, STOPS.length - 1)
      if (next !== activeRef.current) {
        activeRef.current = next
        setActiveStop(next)
      }

      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div className="route-map">
      <svg
        className="route-map__canvas"
        viewBox="0 0 720 420"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="irf-map-paper" x1="0" y1="0" x2="720" y2="420" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FFFDF8" />
            <stop offset="0.55" stopColor="#fffdf6" />
            <stop offset="1" stopColor="#FFEFD8" />
          </linearGradient>

          <linearGradient id="irf-route-line" x1="104" y1="366" x2="452" y2="166" gradientUnits="userSpaceOnUse">
            <stop stopColor="#E87516" />
            <stop offset="1" stopColor="#F5B82E" />
          </linearGradient>

          <linearGradient id="irf-van-body" x1="-17" y1="-9" x2="17" y2="9" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FF8A1F" />
            <stop offset="1" stopColor="#F06A00" />
          </linearGradient>

          <pattern id="irf-map-grid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M36 0H0v36" stroke="#E87516" strokeOpacity="0.05" strokeWidth="1" />
          </pattern>

          <filter id="irf-map-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="6" />
          </filter>

          <filter id="irf-van-shadow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.6" />
          </filter>
        </defs>

        <rect width="720" height="420" fill="url(#irf-map-paper)" />
        <rect width="720" height="420" fill="url(#irf-map-grid)" />

        {/* City blocks: soft purple massing with a few green-gold patches */}
        <g>
          {BLOCKS.map((block) => (
            <rect
              key={block.key}
              x={block.x}
              y={block.y}
              width={block.w}
              height={block.h}
              rx={3}
              fill={block.tone === 'park' ? '#F5B82E' : block.tone === 'gold' ? '#FFC247' : '#E87516'}
              fillOpacity={block.tone === 'park' ? 0.22 : block.tone === 'gold' ? 0.26 : 0.075}
              stroke={block.tone === 'gold' ? '#E99A16' : '#E87516'}
              strokeOpacity={block.tone === 'block' ? 0.11 : 0.18}
              strokeWidth="1"
            />
          ))}
        </g>

        {/* Streets */}
        <g stroke="#EFDAB0" strokeWidth="12" strokeLinecap="round">
          {V_STREETS.map((x) => (
            <path key={`v-${x}`} d={`M${x} -20V440`} />
          ))}
          {H_STREETS.map((y) => (
            <path key={`h-${y}`} d={`M-20 ${y}H740`} />
          ))}
        </g>
        <g stroke="#FFFDF8" strokeWidth="1.4" strokeDasharray="8 10" strokeOpacity="0.75">
          {V_STREETS.map((x) => (
            <path key={`vl-${x}`} d={`M${x} -20V440`} />
          ))}
          {H_STREETS.map((y) => (
            <path key={`hl-${y}`} d={`M-20 ${y}H740`} />
          ))}
        </g>

        {/* Optimised route + vehicle (fade together on each loop) */}
        <g ref={sceneRef} className="route-map__scene">
          <path
            ref={glowRef}
            d={ROUTE_D}
            stroke="#E87516"
            strokeOpacity="0.5"
            strokeWidth="11"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter="url(#irf-map-glow)"
          />
          <path
            ref={pathRef}
            d={ROUTE_D}
            stroke="url(#irf-route-line)"
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <g ref={vanRef} className="route-map__van">
            <g transform="scale(1.18)">
              <ellipse cx="1.5" cy="3" rx="18" ry="11" fill="#4A2E0E" opacity="0.18" filter="url(#irf-van-shadow)" />
              <rect x="-17" y="-9.5" width="34" height="19" rx="5" fill="url(#irf-van-body)" />
              <rect
                x="-17"
                y="-9.5"
                width="34"
                height="19"
                rx="5"
                fill="none"
                stroke="#9A4400"
                strokeOpacity="0.65"
                strokeWidth="1"
              />
              <rect x="-14" y="-6.6" width="16.5" height="13.2" rx="2.2" fill="#FFC247" />
              <rect x="-14" y="-6.6" width="16.5" height="13.2" rx="2.2" fill="none" stroke="#E99A16" strokeOpacity="0.7" strokeWidth="0.8" />
              <rect x="7.4" y="-7.2" width="5.6" height="14.4" rx="2" fill="#FFFDF6" fillOpacity="0.95" />
              <rect x="-11.5" y="-11.6" width="6" height="2.8" rx="1.3" fill="#3A2410" />
              <rect x="-11.5" y="8.8" width="6" height="2.8" rx="1.3" fill="#3A2410" />
              <rect x="3.5" y="-11.6" width="6" height="2.8" rx="1.3" fill="#3A2410" />
              <rect x="3.5" y="8.8" width="6" height="2.8" rx="1.3" fill="#3A2410" />
              <rect x="15.2" y="-5.4" width="1.9" height="3.2" rx="0.95" fill="#FFF3C4" />
              <rect x="15.2" y="2.2" width="1.9" height="3.2" rx="0.95" fill="#FFF3C4" />
            </g>
          </g>
        </g>

        {/* Depot */}
        <g transform={`translate(${DEPOT[0]} ${DEPOT[1]})`}>
          <circle r="9" fill="#FFFDF6" stroke="#F06A00" strokeOpacity="0.45" strokeWidth="1.4" />
          <circle r="4" fill="#F06A00" />
          <g transform="translate(-26 14)">
            <rect width="52" height="14" rx="3" fill="#FFFDF6" fillOpacity="0.95" />
            <text
              x="26"
              y="9.9"
              textAnchor="middle"
              fontSize="6.6"
              letterSpacing="1.1"
              fill="#8A6440"
              fontFamily="Inter, sans-serif"
              fontWeight="600"
            >
              DEPOT
            </text>
          </g>
        </g>

        {/* Delivery stops */}
        {STOPS.map(([x, y], index) => {
          const isDestination = index === STOPS.length - 1
          return (
            <g
              key={`stop-${index}`}
              className={[
                'route-map__stop',
                activeStop === index ? 'is-active' : '',
                isDestination ? 'is-destination' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              transform={`translate(${x} ${y})`}
            >
              <circle className="route-map__stop-halo" cy="-15" r="15" fill="#FFC247" />
              <g className="route-map__pin-body" style={{ animationDelay: `${index * 0.42}s` }}>
                <path
                  className="route-map__pin-head"
                  d="M0 2C0 2-9.6-6.6-9.6-14.2a9.6 9.6 0 1 1 19.2 0C9.6-6.6 0 2 0 2Z"
                  fill={isDestination ? '#F06A00' : '#FF8A1F'}
                  stroke="#C25400"
                  strokeOpacity="0.55"
                  strokeWidth="1"
                />
                <circle cy="-14.2" r="3.5" fill="#FFFDF6" />
              </g>
            </g>
          )
        })}

        {/* Map labels */}
        <g fill="#4A260F" fillOpacity="0.34" fontFamily="Inter, sans-serif" fontSize="7.5" letterSpacing="1.8">
          <text x="556" y="122">NORTHGATE</text>
          <text x="150" y="300">OLD TOWN</text>
        </g>
      </svg>

      <span className="route-map__grain" aria-hidden="true" />

      <div className="route-map__card">
        <div className="route-map__card-head">
          <span className="route-map__badge" aria-hidden="true">
            <svg viewBox="0 0 14 14" fill="none">
              <path
                d="M2.8 7.3 5.7 10.2 11.2 4.4"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <p className="route-map__card-title">Optimal Route Found</p>
        </div>
        <dl className="route-map__card-stats">
          <div className="route-map__stat">
            <dt className="route-map__stat-label">Distance</dt>
            <dd className="route-map__stat-value">12.5 km</dd>
          </div>
          <div className="route-map__stat">
            <dt className="route-map__stat-label">Est. time</dt>
            <dd className="route-map__stat-value route-map__stat-value--accent">28 min</dd>
          </div>
        </dl>
      </div>
    </div>
  )
}
