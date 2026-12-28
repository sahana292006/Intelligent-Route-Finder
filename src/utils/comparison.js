/**
 * Before vs after optimization comparison.
 *
 * Both routes must come from real routing responses for the same travel mode
 * and free-flow assumptions. Nothing here invents a saving.
 */

const EPSILON_METRES = 0.5
const EPSILON_SECONDS = 0.5

function finite(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function sameIds(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    return false
  }
  return left.every((id, index) => id === right[index])
}

function reductionPercent(saved, original) {
  if (!Number.isFinite(saved) || !Number.isFinite(original) || original <= 0) return null
  if (saved < 0) return null
  const percent = (saved / original) * 100
  return Number.isFinite(percent) ? percent : null
}

/**
 * Compares the original order route with the proposed optimized order route.
 * The optimized order is recommended only when it is not worse in distance or
 * travel time and improves at least one of them.
 */
export function buildRouteComparison({
  originalRoute,
  optimizedRoute,
  originalOrder,
  proposedOrder,
  deliverySeconds = 0,
}) {
  const beforeDistance = finite(originalRoute?.distanceMeters)
  const beforeDrive = finite(originalRoute?.durationSeconds)
  const proposedDistance = finite(optimizedRoute?.distanceMeters)
  const proposedDrive = finite(optimizedRoute?.durationSeconds)
  const delivery = finite(deliverySeconds)

  const orderChanged = !sameIds(originalOrder, proposedOrder)
  let useOptimized = false
  let reason = 'same-order'

  if (orderChanged) {
    const worseDistance = proposedDistance > beforeDistance + EPSILON_METRES
    const worseTime = proposedDrive > beforeDrive + EPSILON_SECONDS
    const betterDistance = beforeDistance - proposedDistance > EPSILON_METRES
    const betterTime = beforeDrive - proposedDrive > EPSILON_SECONDS

    if (worseDistance || worseTime) {
      reason = worseDistance && worseTime
        ? 'worse-distance-time'
        : worseDistance
          ? 'worse-distance'
          : 'worse-time'
    } else if (betterDistance || betterTime) {
      useOptimized = true
      reason = 'improved'
    } else {
      reason = 'no-improvement'
    }
  }

  const recommendedRoute = useOptimized ? optimizedRoute : originalRoute
  const afterDistance = useOptimized ? proposedDistance : beforeDistance
  const afterDrive = useOptimized ? proposedDrive : beforeDrive
  const recommendedOrder = useOptimized ? proposedOrder : originalOrder

  const comparison = {
    available: true,
    changed: useOptimized,
    retainedOriginal: orderChanged && !useOptimized,
    reason,
    originalOrder: [...originalOrder],
    proposedOrder: [...proposedOrder],
    optimizedOrder: [...recommendedOrder],
    before: {
      distanceMeters: beforeDistance,
      drivingSeconds: beforeDrive,
      durationSeconds: beforeDrive + delivery,
    },
    after: {
      distanceMeters: afterDistance,
      drivingSeconds: afterDrive,
      durationSeconds: afterDrive + delivery,
    },
    routes: {
      originalGeometry: originalRoute?.geometry ?? [],
      optimizedGeometry: recommendedRoute?.geometry ?? [],
    },
  }

  return { useOptimized, reason, comparison }
}

/**
 * Actual savings from two measured routes:
 *   saved = before - after
 *   percent = saved / before * 100
 * Percentages are null when the original value is zero or the saving is negative.
 */
export function calculateSavings(before, after, beforeCost = null, afterCost = null) {
  const beforeDistance = finite(before?.distanceMeters)
  const beforeDuration = finite(before?.durationSeconds)
  const distanceSaved = beforeDistance - finite(after?.distanceMeters)
  const timeSaved = beforeDuration - finite(after?.durationSeconds)

  const notWorse = distanceSaved >= -EPSILON_METRES && timeSaved >= -EPSILON_SECONDS
  const improved = notWorse && (distanceSaved > EPSILON_METRES || timeSaved > EPSILON_SECONDS)

  const moneySaved =
    Number.isFinite(beforeCost) && Number.isFinite(afterCost)
      ? Math.max(0, beforeCost - afterCost)
      : null

  return {
    improved,
    distanceSavedMeters: Math.max(0, distanceSaved),
    timeSavedSeconds: Math.max(0, timeSaved),
    distancePercent: reductionPercent(Math.max(0, distanceSaved), beforeDistance),
    timePercent: reductionPercent(Math.max(0, timeSaved), beforeDuration),
    moneySaved,
  }
}
