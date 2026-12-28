/**
 * Builds src/main/resources/davanagere-places.json from OpenStreetMap.
 *
 * Why this file exists: Nominatim (the geocoder this app uses) only matches
 * whole words, so "V", "Vi" or "Vin" return nothing at all — there is no prefix
 * search. Typing the first letters of a locality is exactly how people search,
 * so the planner keeps an index of the real `place=*` features around
 * Davanagere and offers those while the user types.
 *
 * The area is the whole service area the app accepts (the same box as
 * `geo.area-viewbox` in application.yml), so every locality the app can route
 * to can also be found by typing its first letters on a phone.
 *
 * Every name in the output is read straight from OpenStreetMap via the
 * Overpass API. Nothing is invented, and the index holds names only — never
 * coordinates. A picked suggestion is resolved by the live geocoder, which is
 * the single source of every latitude and longitude the app uses. That matters:
 * OSM has a "K.T. Jambanna Nagara" node 10 km from the real area, and a stored
 * coordinate would silently send a delivery to the wrong place.
 *
 * Run with:  node backend/scripts/fetch-davanagere-places.mjs
 */
import { writeFile } from 'node:fs/promises'

const UA = 'IntelligentRouteFinder/1.0 (college project)'
const OUT = new URL('../src/main/resources/davanagere-places.json', import.meta.url)

/** The same area box the server accepts: south, west, north, east. */
const AREA = { south: 14.3, west: 75.78, north: 14.58, east: 76.12 }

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

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const query = `[out:json][timeout:60];
(nwr["place"~"^(city|town|village|hamlet|suburb|neighbourhood|quarter|city_district|district|locality|isolated_dwelling)$"](${AREA.south},${AREA.west},${AREA.north},${AREA.east}););
out tags;`

async function fetchOverpass() {
  let lastError
  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(90000),
      })
      if (!response.ok) throw new Error(`${endpoint} answered ${response.status}`)
      return await response.json()
    } catch (error) {
      lastError = error
      console.warn(`Overpass failed at ${endpoint}: ${error.message}`)
    }
  }
  throw lastError
}

const data = await fetchOverpass()
if (!Array.isArray(data?.elements)) {
  throw new Error('Overpass returned an unexpected answer (no elements).')
}

// Names only: coordinates are always looked up live, so a stale or mis-tagged
// OSM node can never move a marker. Duplicate names are collapsed.
const seenNames = new Set()
const places = []
for (const element of data.elements) {
  const name = element?.tags?.name?.trim()
  const place = element?.tags?.place
  if (!name || !PLACE_TYPES.has(place)) continue
  const key = name.toLowerCase()
  if (seenNames.has(key)) continue
  seenNames.add(key)
  places.push({ name, place })
}
places.sort((a, b) => a.name.localeCompare(b.name))

await writeFile(
  OUT,
  `${JSON.stringify(
    {
      source: 'OpenStreetMap place features (names only; coordinates are resolved live)',
      area: 'Davanagere service area',
      fetchedAt: new Date().toISOString().slice(0, 10),
      places,
    },
    null,
    1,
  )}\n`,
)

console.log(`wrote ${places.length} places to ${OUT.pathname}`)
console.log('sample starting with V:', places.filter((p) => /^v/i.test(p.name)).map((p) => `${p.name} (${p.place})`).join(', '))
