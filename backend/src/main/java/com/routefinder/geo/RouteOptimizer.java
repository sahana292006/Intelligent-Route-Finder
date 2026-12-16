package com.routefinder.geo;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Stop-order optimiser working on a road-network cost matrix produced by the
 * routing engine (OSRM's table service). Nothing here invents distances: every
 * candidate order is scored with real driving distance and driving time.
 *
 * <p>For up to {@link #EXACT_LIMIT} destinations every possible order is compared
 * exactly with Held–Karp dynamic programming, so the result really is the best
 * order for those stops. Beyond that a nearest-neighbour route improved by 2-opt
 * is used — a heuristic that usually gets close but can miss the true best order.
 *
 * <p>Selection rules, in this order:
 * <ol>
 *   <li>The estimated total journey time is the driving time plus the delivery
 *       duration at every stop. The time spent at a stop is added before the
 *       arrival at the next stop.</li>
 *   <li>Priority rule: every time a lower-priority stop is placed before a
 *       higher-priority stop, the order's score increases by
 *       {@link #PRIORITY_PENALTY_SECONDS} for each priority level between them
 *       (High is two levels above Low, so that pair adds 10 minutes).</li>
 *   <li>The optimizer chooses the order with the lowest score: driving time plus
 *       the priority penalty. Priority therefore carries greater weight, but it
 *       does not guarantee a fixed order if the extra driving is large. Near-equal
 *       scores are decided by distance, then by the number of inversions.</li>
 * </ol>
 */
final class RouteOptimizer {

    /** Priority ranks: lower is more important. */
    static final int HIGH = 0;
    static final int MEDIUM = 1;
    static final int LOW = 2;

    /** Score added for one lower-priority stop placed before a higher-priority one, per level. */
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
            boolean exact) {

        double scoreSeconds() {
            return drivingSeconds + priorityPenaltySeconds;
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
     */
    static Result solve(
            double[][] duration,
            double[][] distance,
            int[] priority,
            double[] deliverySeconds) {
        int destinationCount = priority.length;
        if (destinationCount <= 1) {
            int[] single = new int[destinationCount];
            for (int i = 0; i < destinationCount; i += 1) single[i] = i + 1;
            return evaluate(
                    single, "no alternative order", duration, distance, priority, deliverySeconds, true);
        }

        List<int[]> candidates = new ArrayList<>();
        int[] nearest = nearestNeighbour(duration, null);
        candidates.add(nearest);
        candidates.add(twoOpt(nearest, duration, priority));

        boolean exact = destinationCount <= EXACT_LIMIT;
        if (exact) candidates.add(exactOrder(duration, priority));

        if (hasNonDefaultPriority(priority)) {
            int[] priorityFirst = nearestNeighbour(duration, priority);
            candidates.add(priorityFirst);
            candidates.add(twoOpt(priorityFirst, duration, priority));
        }

        Result best = null;
        for (int[] order : candidates) {
            Result candidate = evaluate(order, "", duration, distance, priority, deliverySeconds, exact);
            if (best == null || better(candidate, best)) best = candidate;
        }

        assert best != null;
        return new Result(
                best.order(),
                describeMethod(destinationCount, exact),
                best.drivingSeconds(),
                best.deliverySeconds(),
                best.totalSeconds(),
                best.distanceMeters(),
                best.priorityPenaltySeconds(),
                best.priorityInversions(),
                exact);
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
            String method,
            double[][] duration,
            double[][] distance,
            int[] priority,
            double[] deliverySeconds,
            boolean exact) {
        double driving = 0;
        double metres = 0;
        double elapsed = 0;
        double penalty = 0;
        int inversions = 0;
        int previous = 0;

        for (int position = 0; position < order.length; position += 1) {
            int node = order[position];
            double leg = duration[previous][node];
            driving += leg;
            elapsed += leg;
            metres += distance[previous][node];
            previous = node;

            for (int earlier = 0; earlier < position; earlier += 1) {
                int earlierRank = priority[order[earlier] - 1];
                int rank = priority[node - 1];
                if (earlierRank > rank) {
                    inversions += 1;
                    penalty += (earlierRank - rank) * PRIORITY_PENALTY_SECONDS;
                }
            }

            // Delivery time is added before the arrival at the next stop.
            elapsed += deliverySeconds[node - 1];
        }

        double delivery = 0;
        for (double seconds : deliverySeconds) delivery += seconds;

        return new Result(order, method, driving, delivery, elapsed, metres, penalty, inversions, exact);
    }

    /** Lowest score (driving time plus priority penalty), then distance, then inversions. */
    private static boolean better(Result candidate, Result incumbent) {
        double candidateScore = candidate.scoreSeconds();
        double incumbentScore = incumbent.scoreSeconds();
        if (candidateScore < incumbentScore - 1e-6) return true;
        if (candidateScore > incumbentScore + 1e-6) return false;

        if (candidate.priorityInversions() != incumbent.priorityInversions()) {
            return candidate.priorityInversions() < incumbent.priorityInversions();
        }
        if (candidate.distanceMeters() < incumbent.distanceMeters() - 1) return true;
        if (candidate.distanceMeters() > incumbent.distanceMeters() + 1) return false;
        return candidate.drivingSeconds() < incumbent.drivingSeconds();
    }

    /* ---------------- candidate orders ---------------- */

    /**
     * Greedy nearest neighbour. When priorities are supplied, higher-priority
     * stops are taken first and distance only decides within the same priority.
     */
    static int[] nearestNeighbour(double[][] duration, int[] priority) {
        int count = duration.length - 1;
        boolean[] used = new boolean[count];
        int[] order = new int[count];
        int previous = 0;

        for (int position = 0; position < count; position += 1) {
            int best = -1;
            for (int candidate = 0; candidate < count; candidate += 1) {
                if (used[candidate]) continue;
                if (best < 0) {
                    best = candidate;
                    continue;
                }
                if (priority != null && priority[candidate] != priority[best]) {
                    if (priority[candidate] < priority[best]) best = candidate;
                    continue;
                }
                if (duration[previous][candidate + 1] < duration[previous][best + 1]) best = candidate;
            }
            used[best] = true;
            order[position] = best + 1;
            previous = best + 1;
        }
        return order;
    }

    /**
     * Optimal order by Held–Karp dynamic programming for the score used by this
     * optimizer: driving time plus the priority penalty. Service durations are
     * the same for every order, so they are added to the total afterwards.
     */
    static int[] exactOrder(double[][] duration, int[] priority) {
        int count = duration.length - 1;
        if (count == 0) return new int[0];

        int states = 1 << count;
        double[][] best = new double[states][count];
        int[][] parent = new int[states][count];
        for (double[] row : best) Arrays.fill(row, Double.POSITIVE_INFINITY);
        for (int node = 0; node < count; node += 1) {
            best[1 << node][node] = duration[0][node + 1];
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
                            + duration[last + 1][next + 1]
                            + addedPenalty(mask, next, priority);
                    if (nextCost < best[nextMask][next]) {
                        best[nextMask][next] = nextCost;
                        parent[nextMask][next] = last;
                    }
                }
            }
        }

        int full = states - 1;
        int last = 0;
        for (int node = 1; node < count; node += 1) {
            if (best[full][node] < best[full][last]) last = node;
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

    /** Priority penalty caused by appending {@code next} after the stops in {@code mask}. */
    private static double addedPenalty(int mask, int next, int[] priority) {
        double penalty = 0;
        for (int earlier = 0; earlier < priority.length; earlier += 1) {
            if ((mask & (1 << earlier)) == 0) continue;
            int gap = priority[earlier] - priority[next];
            if (gap > 0) penalty += gap * PRIORITY_PENALTY_SECONDS;
        }
        return penalty;
    }

    /** Reverses every segment of the route and keeps any reversal that lowers its score. */
    static int[] twoOpt(int[] initial, double[][] duration, int[] priority) {
        int[] best = initial.clone();
        double bestCost = orderScore(best, duration, priority);
        boolean improved = true;
        int guard = 0;

        while (improved && guard < 200) {
            improved = false;
            guard += 1;
            for (int from = 0; from < best.length - 1; from += 1) {
                for (int to = from + 1; to < best.length; to += 1) {
                    int[] candidate = best.clone();
                    reverse(candidate, from, to);
                    double cost = orderScore(candidate, duration, priority);
                    if (cost < bestCost - 1e-9) {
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

    /** Driving time plus the priority penalty for the whole order. */
    private static double orderScore(int[] order, double[][] duration, int[] priority) {
        double seconds = 0;
        double penalty = 0;
        int previous = 0;
        for (int position = 0; position < order.length; position += 1) {
            int node = order[position];
            seconds += duration[previous][node];
            for (int earlier = 0; earlier < position; earlier += 1) {
                int gap = priority[order[earlier] - 1] - priority[node - 1];
                if (gap > 0) penalty += gap * PRIORITY_PENALTY_SECONDS;
            }
            previous = node;
        }
        return seconds + penalty;
    }

    private static boolean hasNonDefaultPriority(int[] priority) {
        for (int rank : priority) {
            if (rank != MEDIUM) return true;
        }
        return false;
    }
}
