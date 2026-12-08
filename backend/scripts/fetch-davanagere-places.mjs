/**
 * Builds src/main/resources/davanagere-places.json from OpenStreetMap.
 *
 * Why this file exists: Nominatim (the geocoder this app uses) only matches
 * whole words, so "V", "Vi" or "Vin" return nothing at all — there is no prefix
 * search. Typing the first letters of a locality is exactly how people search,
 * so the planner keeps a small index of the real `place=*` nodes around
 * Davanagere and offers those while the user types.
 *
 * Every name in the output is read straight from OpenStreetMap's official map
 * API. Nothing is invented, and the index holds names only — never coordinates.
 * A picked suggestion is resolved by the live geocoder, which is the single
 * source of every latitude and longitude the app uses. That matters: OSM has a
 * "K.T. Jambanna Nagara" node 10 km from the real area, and a stored coordinate
 * would silently send a delivery to the wrong place.
 *
 * Run with:  node backend/scripts/fetch-davanagere-places.mjs
 */
import { writeFile } from 'node:fs/promises'

const UA = 'IntelligentRouteFinder/1.0 (college project)'
const OUT = new URL('../src/main/resources/davanagere-places.json', import.meta.url)

/** Davanagere city and its close surroundings. */
const AREA = { west: 75.84, south: 14.38, east: 76.0, north: 14.54 }
const TILE = 0.04

/** OSM place values that name a locality someone might deliver to. */
const PLACE_TYPES = new Set([
  'city',
  'town',
  'village',
  'hamlet',
  'suburb',
  'neighbourhood',
  'quarter',
  'city_district',
  'district',
  'locality',
  'isolated_dwelling',
])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One bbox request; returns the raw XML, or null when the area is too big. */
async function fetchTile(bbox, depth = 0) {
  const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${bbox.join(',')}`
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) })
  const text = await res.text()

  if (res.ok) return text

  if (res.status === 400 && /too many nodes/i.test(text) && depth < 2) {
    // Split the tile into quarters and try again.
    const [west, south, east, north] = bbox
    const midLon = (west + east) / 2
    const midLat = (south + north) / 2
    const quarters = [
      [west, south, midLon, midLat],
      [midLon, south, east, midLat],
      [west, midLat, midLon, north],
      [midLon, midLat, east, north],
    ]
    let merged = ''
    for (const quarter of quarters) {
      await sleep(1200)
      merged += (await fetchTile(quarter, depth + 1)) ?? ''
    }
    return merged
  }

  throw new Error(`OSM API ${res.status}: ${text.slice(0, 160)}`)
}

/** Extracts every place node: id, name, place type and real coordinates. */
function parsePlaces(xml) {
  const places = []
  const nodePattern = /<node\b([^>]*)>([\s\S]*?)<\/node>/g
  for (const match of xml.matchAll(nodePattern)) {
    const attributes = match[1]
    const body = match[2]
    if (!/k="place"/.test(body)) continue

    const id = (attributes.match(/id="(-?\d+)"/) || [])[1]
    const lat = Number((attributes.match(/lat="([-\d.]+)"/) || [])[1])
    const lon = Number((attributes.match(/lon="([-\d.]+)"/) || [])[1])
    const place = (body.match(/k="place" v="([^"]*)"/) || [])[1]
    const name = (body.match(/k="name" v="([^"]*)"/) || [])[1]

    if (!id || !name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue
    if (!PLACE_TYPES.has(place)) continue

    places.push({ id, name: decodeXml(name), place, lat, lon })
  }
  return places
}

function decodeXml(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

const found = new Map()
const columns = Math.round((AREA.east - AREA.west) / TILE)
const rows = Math.round((AREA.north - AREA.south) / TILE)

for (let column = 0; column < columns; column += 1) {
  for (let row = 0; row < rows; row += 1) {
    const west = AREA.west + column * TILE
    const south = AREA.south + row * TILE
    const bbox = [west.toFixed(4), south.toFixed(4), (west + TILE).toFixed(4), (south + TILE).toFixed(4)]

    const xml = await fetchTile(bbox.map(Number))
    const places = parsePlaces(xml ?? '')
    for (const place of places) found.set(place.id, place)
    console.log(`tile ${column + 1}/${columns}.${row + 1}/${rows}: ${places.length} places (total ${found.size})`)
    await sleep(1200)
  }
}

// Names only: coordinates are always looked up live, so a stale or mis-tagged
// OSM node can never move a marker. Duplicate names are collapsed.
const seenNames = new Set()
const places = [...found.values()]
  .filter(({ name }) => {
    const key = name.toLowerCase()
    if (seenNames.has(key)) return false
    seenNames.add(key)
    return true
  })
  .map(({ name, place }) => ({ name, place }))
  .sort((a, b) => a.name.localeCompare(b.name))

await writeFile(OUT, `${JSON.stringify({ source: 'OpenStreetMap place nodes', area: 'Davanagere, Karnataka', fetchedAt: new Date().toISOString().slice(0, 10), places }, null, 1)}\n`)

console.log(`\nwrote ${places.length} places to ${OUT.pathname}`)
console.log('sample starting with V:', places.filter((p) => /^v/i.test(p.name)).map((p) => `${p.name} (${p.place})`).join(', '))
