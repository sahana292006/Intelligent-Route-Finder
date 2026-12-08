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
 *   <li>an order that meets the delivery deadlines always beats one that misses
 *       them, however much longer it is;</li>
 *   <li>otherwise the shortest driving time wins;</li>
 *   <li>near-equal options are decided by distance, then by how many times a
 *       lower-priority stop is placed ahead of an urgent one.</li>
 * </ol>
 */
final class RouteOptimizer {

    /** Priority ranks: lower is more urgent. */
    static final int URGENT = 0;
    static final int NORMAL = 1;
    static final int LOW = 2;

    /** Exact search is cheap below this size (10! is 3.6M, the DP is far smaller). */
    static final int EXACT_LIMIT = 10;

    /** Two orders whose driving times differ by less than this are "near-equal". */
    private static final double TIE_SECONDS = 60;

    record Result(
            int[] order,
            String method,
            double durationSeconds,
            double distanceMeters,
            double latenessSeconds,
            int priorityInversions,
            boolean exact) {
    }

    private RouteOptimizer() {
    }

    /**
     * @param duration        (n+1)×(n+1) driving seconds; index 0 is the start,
     *                        destinations are 1..n
     * @param distance        (n+1)×(n+1) driving metres, same indexing
     * @param priority        per destination, a {@link #URGENT}/{@link #NORMAL}/{@link #LOW} rank
     * @param deadlineSeconds per destination, allowed driving seconds from departure
     *                        (0 when the delivery has no deadline)
     */
    static Result solve(double[][] duration, double[][] distance, int[] priority, double[] deadlineSeconds) {
        int destinationCount = priority.length;
        if (destinationCount <= 1) {
            int[] single = new int[destinationCount];
            for (int i = 0; i < destinationCount; i += 1) single[i] = i + 1;
            return evaluate(single, "no alternative order", duration, distance, priority, deadlineSeconds, true);
        }

        List<int[]> candidates = new ArrayList<>();
        int[] nearest = nearestNeighbour(duration, null);
        candidates.add(nearest);
        candidates.add(twoOpt(nearest, duration));

        boolean exact = destinationCount <= EXACT_LIMIT;
        if (exact) candidates.add(exactOrder(duration));

        if (hasDeadline(deadlineSeconds) || hasMixedPriority(priority)) {
            candidates.add(nearestNeighbour(duration, priority));
            candidates.add(deadlineOrder(duration, priority, deadlineSeconds));
        }

        Result best = null;
        for (int[] order : candidates) {
            Result candidate = evaluate(order, "", duration, distance, priority, deadlineSeconds, exact);
            if (best == null || better(candidate, best)) best = candidate;
        }

        assert best != null;
        return new Result(
                best.order(),
                describeMethod(destinationCount, exact),
                best.durationSeconds(),
                best.distanceMeters(),
                best.latenessSeconds(),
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
            double[] deadlineSeconds,
            boolean exact) {
        double seconds = 0;
        double metres = 0;
        double late = 0;
        int inversions = 0;
        int previous = 0;

        for (int position = 0; position < order.length; position += 1) {
            int node = order[position];
            seconds += duration[previous][node];
            metres += distance[previous][node];
            previous = node;

            double deadline = deadlineSeconds[node - 1];
            if (deadline > 0 && seconds > deadline) late += seconds - deadline;

            for (int earlier = 0; earlier < position; earlier += 1) {
                if (priority[order[earlier] - 1] > priority[node - 1]) inversions += 1;
            }
        }

        return new Result(order, method, seconds, metres, late, inversions, exact);
    }

    /** Deadline feasibility first, then driving time, then distance, then priority. */
    private static boolean better(Result candidate, Result incumbent) {
        if (candidate.latenessSeconds() < incumbent.latenessSeconds() - 0.5) return true;
        if (candidate.latenessSeconds() > incumbent.latenessSeconds() + 0.5) return false;

        if (candidate.durationSeconds() < incumbent.durationSeconds() - TIE_SECONDS) return true;
        if (candidate.durationSeconds() > incumbent.durationSeconds() + TIE_SECONDS) return false;

        if (candidate.priorityInversions() != incumbent.priorityInversions()) {
            return candidate.priorityInversions() < incumbent.priorityInversions();
        }
        if (candidate.distanceMeters() < incumbent.distanceMeters() - 1) return true;
        if (candidate.distanceMeters() > incumbent.distanceMeters() + 1) return false;
        return candidate.durationSeconds() < incumbent.durationSeconds();
    }

    /* ---------------- candidate orders ---------------- */

    /**
     * Greedy nearest neighbour. When priorities are supplied, more urgent stops
     * are taken first and distance only decides within the same priority.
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

    /** Earliest deadline first, then priority, then distance. */
    static int[] deadlineOrder(double[][] duration, int[] priority, double[] deadlineSeconds) {
        int count = priority.length;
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
                int byDeadline = Double.compare(limit(deadlineSeconds[candidate]), limit(deadlineSeconds[best]));
                if (byDeadline != 0) {
                    if (byDeadline < 0) best = candidate;
                    continue;
                }
                if (priority[candidate] != priority[best]) {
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

    /** Optimal driving time for an open path starting at 0, by Held–Karp DP. */
    static int[] exactOrder(double[][] duration) {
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
                    double nextCost = cost + duration[last + 1][next + 1];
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

    /** Reverses every segment of the route and keeps any reversal that shortens it. */
    static int[] twoOpt(int[] initial, double[][] duration) {
        int[] best = initial.clone();
        double bestCost = pathCost(best, duration);
        boolean improved = true;
        int guard = 0;

        while (improved && guard < 200) {
            improved = false;
            guard += 1;
            for (int from = 0; from < best.length - 1; from += 1) {
                for (int to = from + 1; to < best.length; to += 1) {
                    int[] candidate = best.clone();
                    reverse(candidate, from, to);
                    double cost = pathCost(candidate, duration);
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

    private static double pathCost(int[] order, double[][] duration) {
        double seconds = 0;
        int previous = 0;
        for (int node : order) {
            seconds += duration[previous][node];
            previous = node;
        }
        return seconds;
    }

    private static boolean hasDeadline(double[] deadlineSeconds) {
        for (double deadline : deadlineSeconds) {
            if (deadline > 0) return true;
        }
        return false;
    }

    private static boolean hasMixedPriority(int[] priority) {
        for (int rank : priority) {
            if (rank != NORMAL) return true;
        }
        return false;
    }

    private static double limit(double deadline) {
        return deadline > 0 ? deadline : Double.MAX_VALUE;
    }
}
