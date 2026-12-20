const KEY = 'irf.routePlan.v1'

/**
 * The computed route is handed to the Route Map screen through router state and
 * mirrored in sessionStorage so a refresh (or opening the URL directly) still
 * shows the same journey instead of dumping the user back to the planner.
 */
export function saveRoutePlan(plan) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(plan))
  } catch {
    // Storage can be unavailable (private mode); router state still works.
  }
}

export function readRoutePlan() {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function clearRoutePlan() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing to clean up.
  }
}
