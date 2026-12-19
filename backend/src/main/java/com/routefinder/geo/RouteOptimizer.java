package com.routefinder.geo;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Stop-order optimiser working on a road-network cost matrix produced by the
 * routing engine (OSRM's table service). Nothing here invents distances: every
 * candidate order is scored with real road distance and real road duration.
 *
 * <p><strong>Balanced objective.</strong> Every order is scored with a
 * dimensionless weighted sum of four measures:
 * <ul>
 *   <li>road distance, divided by the original route's road distance (35%),</li>
 *   <li>driving time, divided by the original route's driving time (35%),</li>
 *   <li>estimated fuel use, divided by the original route's fuel use (15%),</li>
 *   <li>estimated fuel cost, divided by the original route's cost (15%).</li>
 * </ul>
 * Fuel use and cost are proportional to road distance for a fixed vehicle, so
 * their ratios equal the distance ratio. They are still included as separate
 * terms. For walking, where there is no fuel, distance and driving time each
 * carry 50%. Dividing by the original route makes the measures comparable: the
 * original order always has a physical score of 1.0.
 *
 * <p><strong>Priority.</strong> A lower-priority stop placed before a
 * higher-priority stop adds a penalty to the score. Each priority level adds
 * {@link #PRIORITY_PENALTY_SECONDS} of driving time, converted to the same
 * normalized scale and weighted by {@link #PRIORITY_WEIGHT}. The optimizer
 * compares this penalty with the real extra distance, time, fuel and cost, so a
 * high-priority stop is moved earlier only when the benefit is worth the
 * detour. A high-priority stop is never forced first at any cost.
 *
 * <p>For up to {@link #EXACT_LIMIT} destinations Held–Karp dynamic programming
 * compares every possible order exactly under this objective. Beyond that, a
 * nearest-neighbour route improved by 2-opt is used. The original order is also
 * always a candidate, so a worse route is never recommended in place of it.
 */
final class RouteOptimizer {

    /** Priority ranks: lower is more important. */
    static final int HIGH = 0;
    static final int MEDIUM = 1;
    static final int LOW = 2;

    /** Balanced objective weights for motor vehicles (sum = 1.0). */
    static final double W_DISTANCE = 0.35;
    static final double W_TIME = 0.35;
    static final double W_FUEL = 0.15;
    static final double W_COST = 0.15;

    /** Balanced objective weights for walking (sum = 1.0). */
    static final double W_DISTANCE_WALK = 0.50;
    static final double W_TIME_WALK = 0.50;

    /** Weight of the priority penalty on the normalized balanced scale. */
    static final double PRIORITY_WEIGHT = 0.35;

    /** Priority penalty per level per inversion, measured as driving seconds. */
    static final double PRIORITY_PENALTY_SECONDS = 300;

    /** Exact search is cheap below this size (10! is 3.6M, the DP is far smaller). */
    static final int EXACT_LIMIT = 10;

    record Result(
            int[] order,
            String method,
            double drivingSeconds,
            double deliverySeconds,
            double totalSeconds,
            double distanceMeters,
            double priorityPenaltySeconds,
            int priorityInversions,
            boolean exact,
            double physicalScore,
            double priorityScore) {

        double score() {
            return physicalScore + priorityScore;
        }
    }

    /** Normalisation values from the original route order (1, 2, ... n). */
    private static final class Baseline {
        final double distance;
        final double seconds;
        final boolean motorised;
        final double distanceWeight;
        final double timeWeight;
        final double fuelWeight;
        final double costWeight;

        Baseline(double[][] duration, double[][] distanceMatrix, boolean motorised) {
            double metres = 0;
            double secondsSum = 0;
            int previous = 0;
            for (int node = 1; node < duration.length; node += 1) {
                secondsSum += duration[previous][node];
                metres += distanceMatrix[previous][node];
                previous = node;
            }
            this.distance = metres;
            this.seconds = secondsSum;
            this.motorised = motorised;
            if (motorised) {
                this.distanceWeight = W_DISTANCE;
                this.timeWeight = W_TIME;
                this.fuelWeight = W_FUEL;
                this.costWeight = W_COST;
            } else {
                this.distanceWeight = W_DISTANCE_WALK;
                this.timeWeight = W_TIME_WALK;
                this.fuelWeight = 0;
                this.costWeight = 0;
            }
        }

        /** Normalized balanced contribution of one leg. */
        double legScore(int fromIndex, int toIndex, double[][] duration, double[][] distanceMatrix) {
            // Fuel and cost are proportional to road distance for the same vehicle.
            double metresRatio = distance > 1e-9 ? distanceMatrix[fromIndex][toIndex] / distance : 0;
            double secondsRatio = seconds > 1e-9 ? duration[fromIndex][toIndex] / seconds : 0;
            return distanceWeight * metresRatio
                    + timeWeight * secondsRatio
                    + fuelWeight * metresRatio
                    + costWeight * metresRatio;
        }

        /** Priority penalty in normalized score units. */
        double priorityScore(double rawPenaltySeconds) {
            if (rawPenaltySeconds <= 0 || seconds <= 1e-9) return 0;
            return PRIORITY_WEIGHT * (rawPenaltySeconds / seconds);
        }
    }

    private RouteOptimizer() {
    }

    /**
     * @param duration        (n+1)×(n+1) driving seconds; index 0 is the start,
     *                        destinations are 1..n
     * @param distance        (n+1)×(n+1) driving metres, same indexing
     * @param priority        per destination, a {@link #HIGH}/{@link #MEDIUM}/{@link #LOW} rank
     * @param deliverySeconds per destination, time spent delivering at that stop
     * @param motorised       true when the travel mode uses fuel
     */
    static Result solve(
            double[][] duration,
            double[][] distance,
            int[] priority,
            double[] deliverySeconds,
            boolean motorised) {
        int destinationCount = priority.length;
        if (destinationCount <= 1) {
            int[] single = new int[destinationCount];
            for (int i = 0; i < destinationCount; i += 1) single[i] = i + 1;
            return evaluate(single, duration, distance, priority, deliverySeconds,
                    new Baseline(duration, distance, motorised), true);
        }

        Baseline baseline = new Baseline(duration, distance, motorised);
        int[] original = new int[destinationCount];
        for (int index = 0; index < destinationCount; index += 1) original[index] = index + 1;

        List<int[]> candidates = new ArrayList<>();
        // The user's own order is always considered, so a worse route is never chosen.
        candidates.add(original);
        candidates.add(twoOpt(original, duration, distance, priority, baseline));

        int[] nearest = nearestNeighbour(duration, distance, priority, baseline, false);
        candidates.add(nearest);
        candidates.add(twoOpt(nearest, duration, distance, priority, baseline));

        boolean hasPriority = hasNonDefaultPriority(priority);
        if (hasPriority) {
            int[] priorityAware = nearestNeighbour(duration, distance, priority, baseline, true);
            candidates.add(priorityAware);
            candidates.add(twoOpt(priorityAware, duration, distance, priority, baseline));
        }

        boolean exact = destinationCount <= EXACT_LIMIT;
        if (exact) {
            candidates.add(exactOrder(duration, distance, priority, baseline));
        }

        Result best = null;
        Result originalResult = null;
        for (int[] order : candidates) {
            Result candidate = evaluate(order, duration, distance, priority, deliverySeconds, baseline, exact);
            if (Arrays.equals(order, original)) originalResult = candidate;
            if (best == null || better(candidate, best)) best = candidate;
        }

        assert best != null && originalResult != null;

        // Without active priority the balanced score is purely physical, so the
        // original order can never be beaten by a route that is worse in all
        // measures. Keep an explicit guard for numerical edge cases.
        if (!hasPriority && best.physicalScore() > originalResult.physicalScore() + 1e-9) {
            best = originalResult;
        }

        return new Result(
                best.order(),
                describeMethod(destinationCount, exact),
                best.drivingSeconds(),
                best.deliverySeconds(),
                best.totalSeconds(),
                best.distanceMeters(),
                best.priorityPenaltySeconds(),
                best.priorityInversions(),
                exact,
                best.physicalScore(),
                best.priorityScore());
    }

    static String describeMethod(int destinationCount, boolean exact) {
        if (destinationCount <= 1) return "single destination — no ordering needed";
        if (exact) return "exact comparison of all possible orders (Held–Karp dynamic programming)";
        return "nearest-neighbour route improved by 2-opt (heuristic for journeys over "
                + EXACT_LIMIT + " stops, so the best order is not guaranteed)";
    }

    /* ---------------- scoring ---------------- */

    private static Result evaluate(
            int[] order,
            double[][] duration,
            double[][] distance,
            int[] priority,
            double[] deliverySeconds,
            Baseline baseline,
            boolean exact) {
        double driving = 0;
        double metres = 0;
        double elapsed = 0;
        double rawPenalty = 0;
        double physical = 0;
        int inversions = 0;
        int previous = 0;

        for (int position = 0; position < order.length; position += 1) {
            int node = order[position];
            driving += duration[previous][node];
            elapsed += duration[previous][node];
            metres += distance[previous][node];
            physical += baseline.legScore(previous, node, duration, distance);
            previous = node;

            for (int earlier = 0; earlier < position; earlier += 1) {
                int gap = priority[order[earlier] - 1] - priority[node - 1];
                if (gap > 0) {
                    inversions += 1;
                    rawPenalty += gap * PRIORITY_PENALTY_SECONDS;
                }
            }

            // Delivery time is added before the arrival at the next stop.
            elapsed += deliverySeconds[node - 1];
        }

        double delivery = 0;
        for (double seconds : deliverySeconds) delivery += seconds;

        return new Result(
                order,
                "",
                driving,
                delivery,
                elapsed,
                metres,
                rawPenalty,
                inversions,
                exact,
                physical,
                baseline.priorityScore(rawPenalty));
    }

    /** Lowest balanced score; ties prefer lower distance, fewer inversions, then less time. */
    private static boolean better(Result candidate, Result incumbent) {
        if (candidate.score() < incumbent.score() - 1e-9) return true;
        if (candidate.score() > incumbent.score() + 1e-9) return false;

        if (candidate.priorityInversions() != incumbent.priorityInversions()) {
            return candidate.priorityInversions() < incumbent.priorityInversions();
        }
        if (candidate.physicalScore() < incumbent.physicalScore() - 1e-9) return true;
        if (candidate.physicalScore() > incumbent.physicalScore() + 1e-9) return false;
        if (candidate.distanceMeters() < incumbent.distanceMeters() - 1) return true;
        if (candidate.distanceMeters() > incumbent.distanceMeters() + 1) return false;
        return candidate.drivingSeconds() < incumbent.drivingSeconds();
    }

    /* ---------------- candidate orders ---------------- */

    /**
     * Greedy nearest neighbour using the balanced leg cost. When
     * {@code usePriority} is true, the priority penalty of adding each candidate
     * is included in the choice, so high priority is weighed against detour cost.
     */
    static int[] nearestNeighbour(
            double[][] duration,
            double[][] distanceMatrix,
            int[] priority,
            Baseline baseline,
            boolean usePriority) {
        int count = duration.length - 1;
        boolean[] used = new boolean[count];
        int[] order = new int[count];
        int previous = 0;
        int visitedMask = 0;

        for (int position = 0; position < count; position += 1) {
            int best = -1;
            double bestCost = Double.POSITIVE_INFINITY;
            for (int candidate = 0; candidate < count; candidate += 1) {
                if (used[candidate]) continue;
                double cost = baseline.legScore(previous, candidate + 1, duration, distanceMatrix);
                if (usePriority) {
                    cost += addedPenaltyScore(visitedMask, candidate, priority, baseline);
                }
                if (cost < bestCost - 1e-12) {
                    bestCost = cost;
                    best = candidate;
                }
            }
            if (best < 0) break;
            used[best] = true;
            visitedMask |= (1 << best);
            order[position] = best + 1;
            previous = best + 1;
        }
        return order;
    }

    /**
     * Optimal order by Held–Karp dynamic programming for the balanced objective
     * plus the priority penalty. Delivery durations are the same in every order,
     * so they do not change the chosen order; they are added to total time later.
     */
    static int[] exactOrder(
            double[][] duration,
            double[][] distanceMatrix,
            int[] priority,
            Baseline baseline) {
        int count = duration.length - 1;
        if (count == 0) return new int[0];

        int states = 1 << count;
        double[][] best = new double[states][count];
        int[][] parent = new int[states][count];
        for (double[] row : best) Arrays.fill(row, Double.POSITIVE_INFINITY);
        for (int node = 0; node < count; node += 1) {
            best[1 << node][node] = baseline.legScore(0, node + 1, duration, distanceMatrix);
            parent[1 << node][node] = -1;
        }

        for (int mask = 1; mask < states; mask += 1) {
            for (int last = 0; last < count; last += 1) {
                double cost = best[mask][last];
                if (cost == Double.POSITIVE_INFINITY || (mask & (1 << last)) == 0) continue;
                for (int next = 0; next < count; next += 1) {
                    if ((mask & (1 << next)) != 0) continue;
                    int nextMask = mask | (1 << next);
                    double nextCost = cost
                            + baseline.legScore(last + 1, next + 1, duration, distanceMatrix)
                            + addedPenaltyScore(mask, next, priority, baseline);
                    if (nextCost < best[nextMask][next] - 1e-12) {
                        best[nextMask][next] = nextCost;
                        parent[nextMask][next] = last;
                    }
                }
            }
        }

        int full = states - 1;
        int last = 0;
        for (int node = 1; node < count; node += 1) {
            if (best[full][node] < best[full][last] - 1e-12) last = node;
        }

        int[] order = new int[count];
        int mask = full;
        for (int position = count - 1; position >= 0; position -= 1) {
            order[position] = last + 1;
            int previous = parent[mask][last];
            mask &= ~(1 << last);
            last = previous;
            if (last < 0 && position > 0) break;
        }
        return order;
    }

    /** Normalized priority penalty for placing {@code next} after the stops in {@code mask}. */
    private static double addedPenaltyScore(int mask, int next, int[] priority, Baseline baseline) {
        double raw = 0;
        for (int earlier = 0; earlier < priority.length; earlier += 1) {
            if ((mask & (1 << earlier)) == 0) continue;
            int gap = priority[earlier] - priority[next];
            if (gap > 0) raw += gap * PRIORITY_PENALTY_SECONDS;
        }
        return baseline.priorityScore(raw);
    }

    /** Reverses every segment of the route and keeps any reversal that lowers its score. */
    static int[] twoOpt(
            int[] initial,
            double[][] duration,
            double[][] distanceMatrix,
            int[] priority,
            Baseline baseline) {
        int[] best = initial.clone();
        double bestCost = orderScore(best, duration, distanceMatrix, priority, baseline);
        boolean improved = true;
        int guard = 0;

        while (improved && guard < 200) {
            improved = false;
            guard += 1;
            for (int from = 0; from < best.length - 1; from += 1) {
                for (int to = from + 1; to < best.length; to += 1) {
                    int[] candidate = best.clone();
                    reverse(candidate, from, to);
                    double cost = orderScore(candidate, duration, distanceMatrix, priority, baseline);
                    if (cost < bestCost - 1e-12) {
                        best = candidate;
                        bestCost = cost;
                        improved = true;
                    }
                }
            }
        }
        return best;
    }

    private static void reverse(int[] order, int from, int to) {
        while (from < to) {
            int swap = order[from];
            order[from] = order[to];
            order[to] = swap;
            from += 1;
            to -= 1;
        }
    }

    /** Balanced physical score plus the priority penalty for the whole order. */
    private static double orderScore(
            int[] order,
            double[][] duration,
            double[][] distanceMatrix,
            int[] priority,
            Baseline baseline) {
        double physical = 0;
        double rawPenalty = 0;
        int previous = 0;
        for (int position = 0; position < order.length; position += 1) {
            int node = order[position];
            physical += baseline.legScore(previous, node, duration, distanceMatrix);
            for (int earlier = 0; earlier < position; earlier += 1) {
                int gap = priority[order[earlier] - 1] - priority[node - 1];
                if (gap > 0) rawPenalty += gap * PRIORITY_PENALTY_SECONDS;
            }
            previous = node;
        }
        return physical + baseline.priorityScore(rawPenalty);
    }

    static boolean hasNonDefaultPriority(int[] priority) {
        for (int rank : priority) {
            if (rank != MEDIUM) return true;
        }
        return false;
    }
}
