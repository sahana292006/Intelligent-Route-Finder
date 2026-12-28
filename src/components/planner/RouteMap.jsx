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
const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/liberty'
const STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark'

const DEFAULT_CENTER = [78.9629, 20.5937]
const DEFAULT_ZOOM = 4
const MAX_FIT_ZOOM = 16
const FIT_PADDING = 72

/** Minimum gap between two markers, in screen pixels. */
const MARKER_GAP = 30

const ORIGINAL_SOURCE = 'original-route'
const ORIGINAL_LAYER = 'original-route-line'
const ROUTE_SOURCE = 'planned-route'
const ROUTE_LAYER = 'planned-route-line'
const TRAFFIC_SOURCE = 'live-traffic'
const TRAFFIC_LAYER = 'live-traffic-points'
const NO_DONE = []

const EMPTY_ROUTE = {
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: [] },
}

const EMPTY_TRAFFIC = {
  type: 'FeatureCollection',
  features: [],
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
function markerElement(point, isDone = false, isNext = false) {
  const element = document.createElement('span')
  const isStart = point.kind === 'start'
  element.className = `route-map__mark${isStart ? ' route-map__mark--start' : ''}${
    isDone ? ' route-map__mark--done' : ''
  }${isNext ? ' route-map__mark--next' : ''}`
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

function popupContent(point, isNext = false) {
  const wrap = document.createElement('div')
  const title = document.createElement('strong')
  title.textContent =
    point.kind === 'start'
      ? point.key === 'current'
        ? 'Your location'
        : 'Start'
      : isNext
        ? `Stop ${point.order} · Next stop`
        : `Stop ${point.order}`
  wrap.appendChild(title)

  const name = document.createElement('p')
  name.textContent = point.name || point.label
  wrap.appendChild(name)

  if (point.name && point.label && point.name !== point.label) {
    const detail = document.createElement('p')
    detail.className = 'route-map__popup-detail'
    detail.textContent = point.label
    wrap.appendChild(detail)
  }

  return wrap
}

export default function RouteMap({
  route,
  originalGeometry = NO_DONE,
  showOriginal = true,
  showOptimized = true,
  focus = null,
  live = null,
  done = NO_DONE,
  next = null,
  traffic = [],
  heading = null,
  navigation = false,
  follow = true,
  followKey = 0,
  tilt = 0,
  mapStyle = 'light',
  recenterToken = 0,
  onMapClick = null,
  onFollowBreak = null,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const initRef = useRef(null)
  const markersRef = useRef([])
  const popupRef = useRef(null)
  const liveMarkerRef = useRef(null)
  // Latest live data, read when the marker is created.
  const latestLive = useRef(live)
  const onMapClickRef = useRef(onMapClick)
  const onFollowBreakRef = useRef(onFollowBreak)
  const navigationRef = useRef(navigation)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    latestLive.current = live
  }, [live])

  useEffect(() => {
    onMapClickRef.current = onMapClick
  }, [onMapClick])

  useEffect(() => {
    onFollowBreakRef.current = onFollowBreak
  }, [onFollowBreak])

  useEffect(() => {
    navigationRef.current = navigation
  }, [navigation])

  const points = useMemo(() => route?.points ?? [], [route])
  const geometry = useMemo(() => route?.geometry ?? [], [route])
  const markers = useMemo(() => uniquePoints(points), [points])
  const routeLine = useMemo(
    () => geometry.map((point) => [point.lon, point.lat]),
    [geometry],
  )
  const originalLine = useMemo(
    () => (originalGeometry ?? []).map((point) => [point.lon, point.lat]),
    [originalGeometry],
  )

  // The map itself is created once; data and camera are handled below.
  useEffect(() => {
    let cancelled = false
    const map = new MapLibreMap({
      container: containerRef.current,
      style: mapStyle === 'dark' ? STYLE_DARK : STYLE_LIGHT,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      scrollZoom: false,
      dragRotate: true,
      pitchWithRotate: true,
      attributionControl: false,
    })

    // 360° view: drag with the right mouse button (or twist with two fingers on
    // a phone) to rotate the map. The compass resets north and also tilts it.
    map.addControl(new NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right')
    // The style carries its own OpenFreeMap / OpenStreetMap attribution.
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right')

    // A tap on the map itself (not on a stop pin or a control) is reported so
    // the phone can expand the map to the whole screen.
    map.on('click', (event) => {
      const target = event.originalEvent?.target
      if (target?.closest?.('.maplibregl-marker, .maplibregl-popup, .maplibregl-ctrl')) return
      onMapClickRef.current?.(event)
    })

    // Panning away during navigation pauses the follow camera.
    map.on('dragstart', (event) => {
      if (event.originalEvent && navigationRef.current) onFollowBreakRef.current?.()
    })

    // "style.load" (unlike "load") does not wait for a rendered frame, so the
    // route still appears when the page was opened in a background tab.
    const init = () => {
      if (cancelled) return
      // Original route stays underneath in muted red with a dashed line, so
      // shared road stretches show the optimized green line without clutter.
      if (!map.getSource(ORIGINAL_SOURCE)) {
        map.addSource(ORIGINAL_SOURCE, { type: 'geojson', data: EMPTY_ROUTE })
        map.addLayer({
          id: ORIGINAL_LAYER,
          type: 'line',
          source: ORIGINAL_SOURCE,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#a96054',
            'line-width': 5,
            'line-opacity': 0.8,
            'line-dasharray': [2, 1.4],
          },
        })
      }
      if (!map.getSource(ROUTE_SOURCE)) {
        map.addSource(ROUTE_SOURCE, { type: 'geojson', data: EMPTY_ROUTE })
        map.addLayer({
          id: ROUTE_LAYER,
          type: 'line',
          source: ROUTE_SOURCE,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#2f8a4c', 'line-width': 5.5 },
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

    initRef.current = init
    if (map.isStyleLoaded()) init()
    else map.once('style.load', init)
    map.once('load', init)

    map.__currentStyle = mapStyle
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
    // The map is created once; the style switch effect below handles later changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Switch the base style when the user toggles light/dark mode, keeping the
  // camera position and re-adding the route layers from the new style.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const target = mapStyle === 'dark' ? STYLE_DARK : STYLE_LIGHT
    // Avoid reloading the same style.
    if (map.__currentStyle === mapStyle) return
    const center = map.getCenter()
    const zoom = map.getZoom()
    const bearing = map.getBearing()
    const pitch = map.getPitch()
    map.__currentStyle = mapStyle
    const apply = () => {
      initRef.current?.()
      map.jumpTo({ center, zoom, bearing, pitch })
    }
    map.once('style.load', apply)
    map.setStyle(target)
  }, [mapStyle])

  // Make the dark base map less black and keep its roads visible.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || mapStyle !== 'dark') return
    const setPaint = (id, prop, value) => {
      if (map.getLayer(id)) map.setPaintProperty(id, prop, value)
    }
    setPaint('background', 'background-color', 'rgb(30,32,36)')
    setPaint('water', 'fill-color', 'rgb(40,44,52)')
    setPaint('waterway', 'line-color', 'rgb(40,44,52)')
    setPaint('highway_minor', 'line-color', '#3a3a3a')
    setPaint('highway_major_inner', 'line-color', 'hsl(0,0%,22%)')
    setPaint('highway_motorway_inner', 'line-color', 'hsl(0,0%,28%)')
    setPaint('highway_major_casing', 'line-color', '#1f1f1f')
  }, [mapStyle, loaded])

  // Recolour the route lines for dark mode so they stay visible at night.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    const routeColor = mapStyle === 'dark' ? '#4ade80' : '#2f8a4c'
    const originalColor = mapStyle === 'dark' ? '#fb923c' : '#a96054'
    if (map.getLayer(ROUTE_LAYER)) {
      map.setPaintProperty(ROUTE_LAYER, 'line-color', routeColor)
    }
    if (map.getLayer(ORIGINAL_LAYER)) {
      map.setPaintProperty(ORIGINAL_LAYER, 'line-color', originalColor)
    }
  }, [mapStyle, loaded])

  // Draw both road lines exactly as the router returned them.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    map.getSource(ORIGINAL_SOURCE)?.setData({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: originalLine.length > 1 ? originalLine : [],
      },
    })
    map.getSource(ROUTE_SOURCE)?.setData({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: routeLine.length > 1 ? routeLine : [],
      },
    })
  }, [routeLine, originalLine, loaded])

  // Route toggles hide or show each line without reloading the map.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    if (map.getLayer(ORIGINAL_LAYER)) {
      map.setLayoutProperty(ORIGINAL_LAYER, 'visibility', showOriginal ? 'visible' : 'none')
    }
    if (map.getLayer(ROUTE_LAYER)) {
      map.setLayoutProperty(ROUTE_LAYER, 'visibility', showOptimized ? 'visible' : 'none')
    }
  }, [showOriginal, showOptimized, loaded])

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
      const isDone = done.includes(point.key)
      const isNext = next === point.key
      const element = markerElement(point, isDone, isNext)
      const marker = new Marker({ element, anchor: 'center' })
        .setLngLat([point.lon, point.lat])
        .addTo(map)

      const show = () => {
        popup
          .setLngLat(marker.getLngLat())
          .setDOMContent(popupContent(point, isNext))
          .addTo(map)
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
  }, [markers, loaded, done, next])

  // Frame the start, every stop and the complete road line, and keep doing so
  // whenever the map is resized.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !markers.length) return undefined
    // A focused stop keeps the camera on itself; refitting would undo the zoom.
    if (focus) return undefined
    // During navigation the follow camera owns the view.
    if (navigation) return undefined

    const fit = () => {
      // A hidden tab can report a zero-sized canvas; fitting then would zoom
      // the whole route into a speck. Wait until the map really has a size.
      const container = map.getContainer()
      if (!container.clientWidth || !container.clientHeight) return

      const bounds = new LngLatBounds()
      markers.forEach((point) => bounds.extend([point.lon, point.lat]))
      routeLine.forEach((coordinate) => bounds.extend(coordinate))
      originalLine.forEach((coordinate) => bounds.extend(coordinate))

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
  }, [markers, routeLine, originalLine, loaded, focus, navigation])

  // The driver's real GPS position, when the device provides one.
  const liveOn = Boolean(live)
  useEffect(() => {
    const map = mapRef.current
    const current = latestLive.current
    if (!map || !loaded || !liveOn || !current) {
      liveMarkerRef.current?.remove()
      liveMarkerRef.current = null
      return undefined
    }

    const element = document.createElement('span')
    element.className = 'route-map__live'
    element.title = 'Your location from this device'
    const arrow = document.createElement('span')
    arrow.className = 'route-map__live-arrow'
    element.appendChild(arrow)

    const marker = new Marker({ element, anchor: 'center' })
      .setLngLat([current.lon, current.lat])
      .addTo(map)

    liveMarkerRef.current = marker
    return () => {
      marker.remove()
      if (liveMarkerRef.current === marker) liveMarkerRef.current = null
    }
  }, [loaded, liveOn])

  // Move the existing marker on each update without recreating it.
  useEffect(() => {
    const marker = liveMarkerRef.current
    if (!marker || !live) return
    marker.setLngLat([live.lon, live.lat])
  }, [live])

  // Rotate the live marker to show the direction of travel.
  useEffect(() => {
    const marker = liveMarkerRef.current
    if (!marker) return
    const element = marker.getElement()
    const arrow = element?.querySelector('.route-map__live-arrow')
    if (!arrow) return
    const value = Number.isFinite(Number(heading)) ? Number(heading) : 0
    arrow.style.transform = `rotate(${value}deg)`
  }, [heading])

  // 3D toggle: eases the map flat or tilted. During navigation the follow
  // camera below owns the pitch.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    if (navigation && follow) return
    if (Math.abs(map.getPitch() - tilt) < 0.5) return
    map.easeTo({ pitch: tilt, duration: 450 })
  }, [tilt, loaded, navigation, follow])

  // Navigation camera: keeps the driver centred, heading up (a full 360°
  // rotation as the phone turns) and tilted, like a turn-by-turn map app.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !navigation || !follow || !live) return
    const lat = Number(live.lat)
    const lon = Number(live.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
    const bearing =
      heading !== null && Number.isFinite(Number(heading))
        ? Number(heading)
        : map.getBearing()
    const height = map.getContainer().clientHeight || 0
    const topPad = Math.min(170, Math.round(height * 0.2))
    const bottomPad = Math.min(240, Math.round(height * 0.3))
    map.easeTo({
      center: [lon, lat],
      zoom: Math.max(map.getZoom(), 16.8),
      bearing,
      pitch: tilt,
      padding: { top: topPad, bottom: bottomPad, left: 0, right: 0 },
      duration: 850,
    })
  }, [navigation, follow, followKey, loaded, live, heading, tilt])

  // Recenter on the device's real GPS position when asked.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !recenterToken) return
    const current = latestLive.current
    if (!current) return
    map.easeTo({ center: [current.lon, current.lat], zoom: Math.max(map.getZoom(), 15), duration: 600 })
  }, [recenterToken, loaded])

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

  return <div className="route-map" ref={containerRef} role="region" aria-label="Route map" />
}
