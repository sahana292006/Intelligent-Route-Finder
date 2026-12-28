# Intelligent Route Finder

A multi-stop delivery route planner and live navigation app.

- Frontend: React + Vite
- Backend: Java Spring Boot
- Database: H2 (dev) or MySQL (mysql profile)
- Maps: OpenStreetMap (OpenFreeMap tiles)
- Routing for planning: OSRM
- Routing for live navigation: Valhalla
- Geolocation: Browser Geolocation API
- Voice: Browser Web Speech API (speechSynthesis)

## Run

Backend:
```bash
cd backend
./mvnw -q -DskipTests spring-boot:run
```
Runs on http://127.0.0.1:8080.

Frontend (desktop):
```bash
npm install
npm run dev
```
Runs on http://127.0.0.1:5173.

Frontend (phone over HTTPS, for GPS):
```bash
npm run cert -- 192.168.x.x
npm run dev:phone -- --bypass-lock
```
Open https://192.168.x.x:5174 on the phone.

Tests:
```bash
npm test
cd backend && ./mvnw test
```

## Navigation architecture

- `src/hooks/useNavigationSession.js` runs the live navigation engine.
- `src/utils/valhallaNavigation.js` turns a Valhalla route into progress, next maneuver and voice text.
- `src/utils/gpsService.js` wraps the browser GPS watch with one watcher only.
- `src/utils/offRoute.js` decides when a fix is really off route.
- `src/utils/navigationVoice.js` speaks English instructions through speechSynthesis.
- `src/hooks/useRouteSimulation.js` provides a labelled simulation mode.
- Backend: `com.routefinder.navigation` package with `/api/navigation/route` and `/api/navigation/reroute`.

## Environment variables

- `VALHALLA_BASE_URL` — Valhalla server (default public demo `https://valhalla1.openstreetmap.de`).
- `VALHALLA_TIMEOUT_MS`, `VALHALLA_LANGUAGE`, `VALHALLA_MIN_INTERVAL_MS`.
- `GEO_ROUTING_URL`, `GEO_FOOT_ROUTING_URL`, `GEO_GEOCODE_URL`.
- `FRONTEND_ORIGIN`, `JWT_SECRET`, `TOMTOM_API_KEY`.

## Valhalla

The default uses the public Valhalla demo server. It is a shared community service
with fair-use limits. It is fine for development and a college demo. For real
traffic, run a self-hosted Valhalla and set `VALHALLA_BASE_URL` (for example
`http://localhost:8002`).

## GPS and voice

- GPS needs a secure context: https:// or localhost. Use `npm run dev:phone`.
- Voice uses `window.speechSynthesis`, prefers `en-IN`, falls back to another English voice.
- If voice is missing, the on-screen instructions still work.

## Troubleshooting

- "This site can't be reached": the PC IP changed; run `npm run dev:phone -- --bypass-lock` again and use the new address.
- "Found another Vite dev process": pass `--bypass-lock`.
- Weak GPS: move to an open area; the status shows the accuracy.
- No voice: check browser speech support; use the Test voice button.
EOF
echo written