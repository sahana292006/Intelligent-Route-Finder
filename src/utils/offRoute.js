/**
 * Off-route detection that does not cry wolf.
 *
 * A single fix can be 30 m out in a city street, so three reliable readings in a
 * row must agree before the route is replaced. A fix with poor accuracy, or a
 * jump too large to be real travel, resets the counter. A cooldown stops repeated
 * reroutes. All values are configurable.
 */
export const DEFAULT_OFF_ROUTE = {
  thresholdMetres: 50,
  requiredSamples: 3,
  cooldownMs: 15000,
  maxAccuracyMetres: 100,
  maxJumpMetres: 400,
}

export function createOffRouteDetector(options = {}) {
  const config = { ...DEFAULT_OFF_ROUTE, ...options }
  let samples = 0
  let cooldownUntil = 0
  let lastPoint = null
  let lastAt = 0

  return {
    config,
    /** Feeds one fix. Returns what happened, never a reroute by itself. */
    addFix({ point, accuracy, distanceToRoute, now = Date.now(), metresBetween }) {
      // A jump faster than a car can travel, or a weak fix, is ignored.
      const jumped = Boolean(
        lastPoint && metresBetween && metresBetween(lastPoint, point) > config.maxJumpMetres,
      )
      const elapsed = now - lastAt
      const tooFast =
        Boolean(lastPoint && metresBetween) &&
        metresBetween(lastPoint, point) / Math.max(1, elapsed / 1000) > 55

      lastPoint = point
      lastAt = now

      if (jumped || tooFast) {
        samples = 0
        return { offRoute: false, skipReason: 'jump', distanceToRoute }
      }

      const fixAccuracy = Number(accuracy)
      if (!Number.isFinite(fixAccuracy) || fixAccuracy <= 0 || fixAccuracy > config.maxAccuracyMetres) {
        samples = 0
        return { offRoute: false, skipReason: 'accuracy', distanceToRoute }
      }

      if (!Number.isFinite(distanceToRoute)) {
        return { offRoute: false, skipReason: 'no-route', distanceToRoute }
      }

      // Compare the road distance with the distance the fix itself allows.
      const beyond = distanceToRoute - Math.max(fixAccuracy, 5)
      const offRoute = beyond > config.thresholdMetres
      samples = offRoute ? samples + 1 : 0

      if (!offRoute) return { offRoute: false, distanceToRoute, samples }
      if (now < cooldownUntil) {
        return { offRoute: true, reroute: false, cooling: true, distanceToRoute, samples }
      }
      if (samples < config.requiredSamples) {
        return { offRoute: true, reroute: false, distanceToRoute, samples }
      }

      samples = 0
      cooldownUntil = now + config.cooldownMs
      return { offRoute: true, reroute: true, distanceToRoute, samples: 0 }
    },
    /** After a successful reroute the counters start from zero again. */
    reset() {
      samples = 0
      lastPoint = null
      lastAt = 0
    },
    cooldownRemaining(now = Date.now()) {
      return Math.max(0, cooldownUntil - now)
    },
  }
}
