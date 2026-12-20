import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// Vite bundles MapLibre's tile worker as its own self-contained file; without
// this the worker URL resolves inside the dependency cache and never loads.
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import './RouteMap.css'

setWorkerUrl(mapWorkerUrl)

/**
 * A key-free, light vector style: roads, road names, buildings and places only.
 * It carries no points of interest, which keeps the planned route the loudest
 * element on screen.
 */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'

const DEFAULT_CENTER = [78.9629, 20.5937]
const DEFAULT_ZOOM = 4
const MAX_FIT_ZOOM = 16
const FIT_PADDING = 72

/** Minimum gap between two markers, in screen pixels. */
const MARKER_GAP = 30

const ROUTE_SOURCE = 'planned-route'
const ROUTE_LAYER = 'planned-route-line'
const ZONE_SOURCE = 'condition-zone'
const ZONE_FILL_LAYER = 'condition-zone-fill'
const ZONE_LINE_LAYER = 'condition-zone-line'
const TRAFFIC_SOURCE = 'live-traffic'
const TRAFFIC_LAYER = 'live-traffic-points'
const NO_DONE = []

const EMPTY_ROUTE = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: [] },
}

const EMPTY_ZONE = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [] },
}

const EMPTY_TRAFFIC = {
  type: 'FeatureCollection',
  features: [],
}

/** A small geographic circle around the simulated road stretch. */
function zoneFeature(condition) {
  const lat = Number(condition?.lat)
  const lon = Number(condition?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return EMPTY_ZONE
  const radius = Math.max(20, Math.min(1200, Number(condition.radiusMeters) || 100))
  const ring = []
  const points = 48
  for (let i = 0; i <= points; i += 1) {
    const angle = (i / points) * Math.PI * 2
    const dLat = (radius * Math.cos(angle)) / 111320
    const dLon =
      (radius * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180) || 1)
    ring.push([lon + dLon, lat + dLat])
  }
  return {
    type: 'Feature',
    properties: { closed: Boolean(condition.closed) },
    geometry: { type: 'Polygon', coordinates: [ring] },
  }
}

/** One marker per place, so a repeated location never stacks two pins. */
function uniquePoints(points) {
  const seen = new Set()
  return points.filter((point) => {
    const id = `${Math.round(point.lat * 1e5)}:${Math.round(point.lon * 1e5)}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/**
 * Nudges markers apart when stops sit closer than a marker's width, so every
 * number stays readable. Positions are computed in screen pixels for the
 * current zoom, then converted back to coordinates.
 */
function spreadPositions(map, points) {
  const base = points.map((point) => map.project([point.lon, point.lat]))
  const shift = base.map(() => ({ x: 0, y: 0 }))

  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false
    for (let i = 0; i < base.length; i += 1) {
      for (let j = i + 1; j < base.length; j += 1) {
        const dx = base[i].x + shift[i].x - (base[j].x + shift[j].x)
        const dy = base[i].y + shift[i].y - (base[j].y + shift[j].y)
        const distance = Math.hypot(dx, dy)
        if (distance >= MARKER_GAP) continue

        const push = (MARKER_GAP - distance) / 2 + 0.5
        const sameSpot = distance < 0.01
        const angle = (Math.PI * 2 * i) / Math.max(base.length, 2)
        const ux = sameSpot ? Math.cos(angle) : dx / distance
        const uy = sameSpot ? Math.sin(angle) : dy / distance

        shift[i].x += ux * push
        shift[i].y += uy * push
        shift[j].x -= ux * push
        shift[j].y -= uy * push
        moved = true
      }
    }
    if (!moved) break
  }

  return base.map((point, index) => {
    const shifted = map.unproject([point.x + shift[index].x, point.y + shift[index].y])
    return [shifted.lng, shifted.lat]
  })
}

/** A compact circular marker: a numbered stop, or a dot for the start. */
function markerElement(point, isDone = false) {
  const element = document.createElement('span')
  const isStart = point.kind === 'start'
  element.className = `route-map__mark${isStart ? ' route-map__mark--start' : ''}${
    isDone ? ' route-map__mark--done' : ''
  }`
  element.title = point.label || point.name

  if (isStart) {
    const dot = document.createElement('span')
    dot.className = 'route-map__mark-dot'
    element.appendChild(dot)
  } else {
    element.textContent = isDone ? '✓' : point.order
  }

  return element
}

/** Top-down delivery bike for the DEMO marker, pointing north at 0 degrees. */
function demoBikeElement() {
  const element = document.createElement('span')
  element.className = 'route-map__bike'
  element.title = 'Demo delivery bike — simulated movement on the planned road route (not real GPS)'
  element.innerHTML = `
    <svg viewBox="0 0 36 44" width="34" height="42" aria-hidden="true">
      <ellipse cx="18" cy="41" rx="11" ry="3" fill="rgba(74,46,14,0.22)" />
      <rect x="14.2" y="2" width="7.6" height="10" rx="3.8" fill="#3d2a12" />
      <rect x="14.2" y="31" width="7.6" height="10" rx="3.8" fill="#3d2a12" />
      <path d="M18 8c4.8 0 7.8 3.2 7.8 8v12.5c0 4-2.8 6.7-7.8 6.7s-7.8-2.7-7.8-6.7V16c0-4.8 3-8 7.8-8Z" fill="#f28c18" stroke="#fff7e6" stroke-width="1.8" />
      <path d="M10.5 17.5h15" stroke="#4a2e0e" stroke-width="2.6" stroke-linecap="round" />
      <rect x="11.5" y="20" width="13" height="11" rx="2.8" fill="#ffcf6a" stroke="#b35a0c" stroke-width="1.2" />
      <circle cx="18" cy="25.5" r="2.6" fill="#e87516" />
      <circle cx="18" cy="14.5" r="4.2" fill="#fff4d6" stroke="#4a2e0e" stroke-width="1.2" />
      <path d="M14.6 14.2a3.6 3.6 0 0 1 6.8 0" fill="#e87516" />
    </svg>`
  return element
}

function popupContent(point) {
  const wrap = document.createElement('div')
  const title = document.createElement('strong')
  title.textContent = point.kind === 'start' ? 'Start' : `Stop ${point.order}`
  wrap.appendChild(title)

  const name = document.createElement('p')
  name.textContent = point.name || point.label
  wrap.appendChild(name)

  if (point.name && point.label) {
    const detail = document.createElement('p')
    detail.className = 'route-map__popup-detail'
    detail.textContent = point.label
    wrap.appendChild(detail)
  }

  return wrap
}

export default function RouteMap({
  route,
  focus = null,
  live = null,
  done = NO_DONE,
  condition = null,
  traffic = [],
  picking = false,
  onPick = null,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef([])
  const popupRef = useRef(null)
  const liveMarkerRef = useRef(null)
  // Latest live data, read when the marker is created.
  const latestLive = useRef(live)
  const latestOnPick = useRef(onPick)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    latestLive.current = live
  }, [live])

  useEffect(() => {
    latestOnPick.current = onPick
  }, [onPick])

  const points = useMemo(() => route?.points ?? [], [route])
  const geometry = useMemo(() => route?.geometry ?? [], [route])
  const markers = useMemo(() => uniquePoints(points), [points])
  const routeLine = useMemo(
    () => geometry.map((point) => [point.lon, point.lat]),
    [geometry],
  )

  // The map itself is created once; data and camera are handled below.
  useEffect(() => {
    let cancelled = false
    const map = new MapLibreMap({
      container: containerRef.current,
      style: STYLE_URL,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      scrollZoom: false,
      dragRotate: false,
      attributionControl: false,
    })

    map.touchZoomRotate.disableRotation()
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    // The style carries its own OpenFreeMap / OpenStreetMap attribution.
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right')

    // "style.load" (unlike "load") does not wait for a rendered frame, so the
    // route still appears when the page was opened in a background tab.
    const init = () => {
      if (cancelled) return
      if (!map.getSource(ROUTE_SOURCE)) {
        map.addSource(ROUTE_SOURCE, { type: 'geojson', data: EMPTY_ROUTE })
        map.addLayer({
          id: ROUTE_LAYER,
          type: 'line',
          source: ROUTE_SOURCE,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#e87516', 'line-width': 6 },
        })
      }
      if (!map.getSource(ZONE_SOURCE)) {
        map.addSource(ZONE_SOURCE, { type: 'geojson', data: EMPTY_ZONE })
        map.addLayer({
          id: ZONE_FILL_LAYER,
          type: 'fill',
          source: ZONE_SOURCE,
          paint: {
            'fill-color': ['case', ['==', ['get', 'closed'], true], '#c0391b', '#f59e0b'],
            'fill-opacity': 0.18,
          },
        })
        map.addLayer({
          id: ZONE_LINE_LAYER,
          type: 'line',
          source: ZONE_SOURCE,
          paint: {
            'line-color': ['case', ['==', ['get', 'closed'], true], '#b3311a', '#d97706'],
            'line-width': 2.5,
            'line-dasharray': [2, 1.6],
          },
        })
      }
      // One dot per real TomTom sample point, coloured by its condition.
      // No dot is drawn without a sample, so no location is guessed.
      if (!map.getSource(TRAFFIC_SOURCE)) {
        map.addSource(TRAFFIC_SOURCE, { type: 'geojson', data: EMPTY_TRAFFIC })
        map.addLayer({
          id: TRAFFIC_LAYER,
          type: 'circle',
          source: TRAFFIC_SOURCE,
          paint: {
            'circle-radius': ['case', ['==', ['get', 'closure'], true], 9, 6.5],
            'circle-color': [
              'case',
              ['==', ['get', 'closure'], true], '#8a1c0c',
              ['==', ['get', 'status'], 'heavy'], '#c0391b',
              ['==', ['get', 'status'], 'moderate'], '#e87516',
              '#2e8646',
            ],
            'circle-stroke-color': '#fffdf8',
            'circle-stroke-width': 1.6,
          },
        })
      }
      setLoaded(true)
    }

    if (map.isStyleLoaded()) init()
    else map.once('style.load', init)
    map.once('load', init)

    mapRef.current = map

    // Fill the layout on first paint and after any container resize.
    const observer = new ResizeObserver(() => map.resize())
    observer.observe(containerRef.current)

    return () => {
      cancelled = true
      observer.disconnect()
      markersRef.current.forEach((entry) => entry.marker.remove())
      markersRef.current = []
      popupRef.current?.remove()
      popupRef.current = null
      map.remove()
      mapRef.current = null
      setLoaded(false)
    }
  }, [])

  // Draw the road line exactly as the router returned it.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    const source = map.getSource(ROUTE_SOURCE)
    source?.setData({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: routeLine.length > 1 ? routeLine : [],
      },
    })
  }, [routeLine, loaded])

  // Show the simulated road stretch as a small circle on the map.
  const zone = useMemo(() => zoneFeature(condition), [condition])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    map.getSource(ZONE_SOURCE)?.setData(zone)
  }, [zone, loaded])

  // Draw exactly the points TomTom answered for, nothing more.
  const trafficData = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: (traffic ?? [])
        .filter(
          (sample) =>
            Number.isFinite(Number(sample?.lat)) && Number.isFinite(Number(sample?.lon)),
        )
        .map((sample) => ({
          type: 'Feature',
          properties: {
            status:
              sample.status ||
              (sample.ratio > 1.6 ? 'heavy' : sample.ratio > 1.11 ? 'moderate' : 'light'),
            closure: Boolean(sample.roadClosure),
          },
          geometry: {
            type: 'Point',
            coordinates: [Number(sample.lon), Number(sample.lat)],
          },
        })),
    }),
    [traffic],
  )
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    map.getSource(TRAFFIC_SOURCE)?.setData(trafficData)
  }, [trafficData, loaded])

  // While picking, each map click reports a coordinate so the page can snap it
  // to the nearest point of the route line.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return undefined
    const canvas = map.getCanvas()
    if (!picking) {
      canvas.style.cursor = ''
      return undefined
    }
    canvas.style.cursor = 'crosshair'
    const handleClick = (event) => {
      latestOnPick.current?.({ lat: event.lngLat.lat, lon: event.lngLat.lng })
    }
    map.on('click', handleClick)
    return () => {
      map.off('click', handleClick)
      canvas.style.cursor = ''
    }
  }, [picking, loaded])

  // Markers, spread apart where stops would cover one another.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return undefined

    const popup = new Popup({
      offset: 18,
      closeButton: false,
      closeOnClick: false,
      className: 'route-map__popup',
    })
    popupRef.current = popup

    markersRef.current = markers.map((point) => {
      const element = markerElement(point, done.includes(point.key))
      const marker = new Marker({ element, anchor: 'center' })
        .setLngLat([point.lon, point.lat])
        .addTo(map)

      const show = () => {
        popup.setLngLat(marker.getLngLat()).setDOMContent(popupContent(point)).addTo(map)
      }
      element.addEventListener('mouseenter', show)
      element.addEventListener('focus', show)
      element.addEventListener('mouseleave', () => popup.remove())

      return { marker, element, show }
    })

    const place = () => {
      const positions = spreadPositions(map, markers)
      markersRef.current.forEach((entry, index) => {
        if (positions[index]) entry.marker.setLngLat(positions[index])
      })
    }

    place()
    map.on('zoomend', place)

    return () => {
      map.off('zoomend', place)
      markersRef.current.forEach((entry) => {
        entry.element.removeEventListener('mouseenter', entry.show)
        entry.element.removeEventListener('focus', entry.show)
        entry.marker.remove()
      })
      markersRef.current = []
      popup.remove()
      popupRef.current = null
    }
  }, [markers, loaded, done])

  // Frame the start, every stop and the complete road line, and keep doing so
  // whenever the map is resized.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !markers.length) return undefined
    // A focused stop keeps the camera on itself; refitting would undo the zoom.
    if (focus) return undefined

    const fit = () => {
      // A hidden tab can report a zero-sized canvas; fitting then would zoom
      // the whole route into a speck. Wait until the map really has a size.
      const container = map.getContainer()
      if (!container.clientWidth || !container.clientHeight) return

      const bounds = new LngLatBounds()
      markers.forEach((point) => bounds.extend([point.lon, point.lat]))
      routeLine.forEach((coordinate) => bounds.extend(coordinate))

      if (bounds.isEmpty()) {
        map.jumpTo({ center: [markers[0].lon, markers[0].lat], zoom: 15 })
        return
      }
      map.fitBounds(bounds, {
        padding: FIT_PADDING,
        maxZoom: MAX_FIT_ZOOM,
        duration: 0,
      })
    }

    // Returning to the tab gives the map its real size for the first time.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      map.resize()
      fit()
    }

    fit()
    map.on('resize', fit)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      map.off('resize', fit)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [markers, routeLine, loaded, focus])

  // The driver's position: a blue dot for real GPS, a rotating delivery bike
  // for demo mode. Demo movement is clearly separate from real GPS.
  const liveOn = Boolean(live)
  const liveSimulated = Boolean(live?.simulated)
  useEffect(() => {
    const map = mapRef.current
    const current = latestLive.current
    if (!map || !loaded || !liveOn || !current) {
      liveMarkerRef.current?.remove()
      liveMarkerRef.current = null
      return undefined
    }

    const element = liveSimulated
      ? demoBikeElement()
      : Object.assign(document.createElement('span'), {
          className: 'route-map__live',
          title: 'Your GPS position',
        })

    const marker = new Marker({
      element,
      anchor: 'center',
      rotation: liveSimulated ? ((current.heading ?? 0) * 180) / Math.PI : 0,
      rotationAlignment: 'map',
    })
      .setLngLat([current.lon, current.lat])
      .addTo(map)

    liveMarkerRef.current = marker
    return () => {
      marker.remove()
      if (liveMarkerRef.current === marker) liveMarkerRef.current = null
    }
  }, [loaded, liveOn, liveSimulated])

  // Move the existing marker on each update without recreating it.
  useEffect(() => {
    const marker = liveMarkerRef.current
    if (!marker || !live) return
    marker.setLngLat([live.lon, live.lat])
    if (live.simulated) {
      marker.setRotation(((live.heading ?? 0) * 180) / Math.PI)
    }
  }, [live])

  // Picking a stop pans the map to it and leaves every other marker and the
  // whole route line in place.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !focus) return
    map.easeTo({
      center: [focus.lon, focus.lat],
      zoom: Math.max(map.getZoom(), 15.5),
      duration: 600,
    })
  }, [focus, loaded])

  return <div className="route-map" ref={containerRef} role="region" aria-label="Planned route map" />
}
