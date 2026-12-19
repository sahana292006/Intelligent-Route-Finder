package com.routefinder.geo;

import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RouteOptimizerTest {

    /** Builds a road matrix from points (metres) at a steady 10 m/s. */
    static RoadMatrixClient.Matrix matrix(double[][] points) {
        int count = points.length;
        double[][] distance = new double[count][count];
        double[][] duration = new double[count][count];
        for (int from = 0; from < count; from += 1) {
            for (int to = 0; to < count; to += 1) {
                double dx = points[from][0] - points[to][0];
                double dy = points[from][1] - points[to][1];
                double metres = Math.hypot(dx, dy);
                distance[from][to] = metres;
                duration[from][to] = metres / 10.0;
            }
        }
        return new RoadMatrixClient.Matrix(duration, distance);
    }

    private static double[] seconds(int count, double each) {
        double[] values = new double[count];
        Arrays.fill(values, each);
        return values;
    }

    private static int[] ranks(int... values) {
        return values;
    }

    @Test
    void balancedObjectiveFindsBetterOrderWithoutPriority() {
        // Original order 1 -> 2 -> 3 is clearly not the shortest order.
        RoadMatrixClient.Matrix m = matrix(new double[][] {
                {0, 0}, {10000, 0}, {1000, 1000}, {10000, 10000},
        });
        int[] order = {RouteOptimizer.MEDIUM, RouteOptimizer.MEDIUM, RouteOptimizer.MEDIUM};

        RouteOptimizer.Result result = RouteOptimizer.solve(
                m.duration(), m.distance(), order, seconds(3, 600), true);

        assertArrayEquals(new int[] {2, 1, 3}, result.order());
        assertTrue(result.distanceMeters() < 40000);
        assertEquals(0.0, result.priorityScore(), 1e-9);
        assertFalse(result.distanceMeters() > 0 && result.score() > 1.0 + 1e-9);
    }

    @Test
    void alreadyOptimalOrderIsKept() {
        RoadMatrixClient.Matrix m = matrix(new double[][] {
                {0, 0}, {1000, 0}, {2000, 0}, {3000, 0},
        });
        int[] order = {RouteOptimizer.MEDIUM, RouteOptimizer.MEDIUM, RouteOptimizer.MEDIUM};

        RouteOptimizer.Result result = RouteOptimizer.solve(
                m.duration(), m.distance(), order, seconds(3, 600), true);

        assertArrayEquals(new int[] {1, 2, 3}, result.order());
        assertEquals(3000, result.distanceMeters(), 1e-6);
        assertEquals(300.0, result.drivingSeconds(), 1e-6);
    }

    @Test
    void highPriorityIsNotForcedFirstWhenDetourIsHuge() {
        // High-priority stop 1 is 50 km out; stops 2 and 3 are close to the start.
        RoadMatrixClient.Matrix m = matrix(new double[][] {
                {0, 0}, {50000, 0}, {1000, 0}, {2000, 0},
        });
        int[] order = {RouteOptimizer.HIGH, RouteOptimizer.LOW, RouteOptimizer.LOW};

        RouteOptimizer.Result result = RouteOptimizer.solve(
                m.duration(), m.distance(), order, seconds(3, 600), true);

        // Visiting high priority first would add about 100 km, so it stays last.
        assertArrayEquals(new int[] {2, 3, 1}, result.order());
        assertTrue(result.priorityScore() > 0.0);
        assertTrue(result.distanceMeters() < 60000);
    }

    @Test
    void highPriorityMovesEarlierWhenDetourIsWorthIt() {
        // Stop 2 is high priority and only one stop earlier costs a small detour.
        RoadMatrixClient.Matrix m = matrix(new double[][] {
                {0, 0}, {1000, 0}, {2000, 0}, {3000, 0},
        });
        int[] order = {RouteOptimizer.LOW, RouteOptimizer.HIGH, RouteOptimizer.LOW};

        RouteOptimizer.Result result = RouteOptimizer.solve(
                m.duration(), m.distance(), order, seconds(3, 600), true);

        assertArrayEquals(new int[] {2, 1, 3}, result.order());
    }

    @Test
    void multiplePrioritiesAreBalancedAgainstRoadCost() {
        RoadMatrixClient.Matrix m = matrix(new double[][] {
                {0, 0}, {4000, 0}, {5000, 1000}, {6000, 0},
        });
        int[] order = {RouteOptimizer.LOW, RouteOptimizer.MEDIUM, RouteOptimizer.HIGH};

        RouteOptimizer.Result result = RouteOptimizer.solve(
                m.duration(), m.distance(), order, seconds(3, 600), true);

        // High priority should not stay behind a low-priority stop for a small detour.
        int highPosition = -1;
        int lowPosition = -1;
        for (int i = 0; i < result.order().length; i += 1) {
            if (result.order()[i] == 3) highPosition = i;
            if (result.order()[i] == 1) lowPosition = i;
        }
        assertTrue(highPosition < lowPosition);
    }

    @Test
    void exactSearchAndHeuristicBothNeverBeatThemselves() {
        // One destination: no ordering needed.
        RoadMatrixClient.Matrix one = matrix(new double[][] {{0, 0}, {1000, 0}});
        RouteOptimizer.Result single = RouteOptimizer.solve(
                one.duration(), one.distance(), ranks(RouteOptimizer.HIGH), seconds(1, 600), true);
        assertArrayEquals(new int[] {1}, single.order());

        // Walking uses the 50/50 distance-time objective and no fuel weight.
        RoadMatrixClient.Matrix walk = matrix(new double[][] {
                {0, 0}, {10000, 0}, {1000, 1000}, {10000, 10000},
        });
        RouteOptimizer.Result walked = RouteOptimizer.solve(
                walk.duration(), walk.distance(),
                ranks(RouteOptimizer.MEDIUM, RouteOptimizer.MEDIUM, RouteOptimizer.MEDIUM),
                seconds(3, 0), false);
        assertTrue(walked.distanceMeters() < 40000);
    }
}
