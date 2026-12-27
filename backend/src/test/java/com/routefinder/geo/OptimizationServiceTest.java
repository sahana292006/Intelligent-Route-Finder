package com.routefinder.geo;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class OptimizationServiceTest {

    private static OptimizeRequest request(OptimizeRequest.Stop... stops) {
        return new OptimizeRequest(
                new LatLng(0, 0),
                List.of(stops),
                "four_wheeler",
                "petrol",
                15.0,
                100.0,
                "INR",
                null);
    }

    private static OptimizationService serviceFor(double[][] points) {
        RoadMatrixClient matrices = mock(RoadMatrixClient.class);
        RoadMatrixClient.Matrix matrix = RouteOptimizerTest.matrix(points);
        when(matrices.fetch(anyList(), any(TravelMode.class))).thenReturn(matrix);
        return new OptimizationService(matrices);
    }

    private static OptimizeRequest.Stop stop(String id, double lat, double lon, String priority) {
        return new OptimizeRequest.Stop(id, lat, lon, priority, 10);
    }

    @Test
    void noPriorityUsesBalancedObjectiveAndNeverReturnsWorseRoute() {
        OptimizationService service = serviceFor(new double[][] {
                // Lat/lon values only define relative road distances in this test matrix.
                {0, 0}, {1000, 0}, {2000, 0}, {3000, 0},
        });
        // Original order is already increasing along the line: 1 -> 2 -> 3.
        OptimizeResponse response = service.optimize(request(
                stop("a", 0, 0, null),
                stop("b", 0, 0, null),
                stop("c", 0, 0, null)));

        assertFalse(response.priorityUsed());
        assertNull(response.tradeoff());
        assertFalse(response.changed());
        assertEquals(3000.0, response.original().distanceMeters(), 1e-6);
        assertEquals(3000.0, response.optimized().distanceMeters(), 1e-6);
        assertTrue(response.optimized().durationSeconds() <= response.original().durationSeconds() + 1e-9);
        assertTrue(response.optimized().energyCost() <= response.original().energyCost() + 1e-9);
        assertTrue(response.reasons().stream().anyMatch(text -> text.contains("No high or low priority")));
    }

    @Test
    void suboptimalOriginalRouteIsImprovedAndFuelIsRecalculated() {
        OptimizationService service = serviceFor(new double[][] {
                {0, 0}, {10000, 0}, {1000, 1000}, {10000, 10000},
        });
        OptimizeResponse response = service.optimize(request(
                stop("a", 0, 0, null),
                stop("b", 0, 0, null),
                stop("c", 0, 0, null)));

        assertTrue(response.changed());
        assertEquals(List.of("b", "a", "c"), response.order());
        assertTrue(response.optimized().distanceMeters() < response.original().distanceMeters());
        assertTrue(response.optimized().durationSeconds() < response.original().durationSeconds());
        assertEquals(30 * 60, response.optimized().durationSeconds()
                - response.optimized().drivingSeconds(), 1e-6);
        // Petrol: 15 km/L at 100 per litre. Consumption = km / 15, cost = consumption * 100.
        double km = response.optimized().distanceMeters() / 1000.0;
        assertEquals(km / 15.0, response.optimized().fuelAmount(), 1e-3);
        assertEquals((km / 15.0) * 100.0, response.optimized().energyCost(), 0.02);
        assertEquals(response.original().distanceMeters() - response.optimized().distanceMeters(),
                response.savedDistanceMeters(), 1e-6);
    }

    @Test
    void priorityTradeoffIsExplainedWithRealCosts() {
        OptimizationService service = serviceFor(new double[][] {
                {0, 0}, {1000, 0}, {2000, 0}, {3000, 0},
        });
        OptimizeResponse response = service.optimize(request(
                stop("low", 0, 0, "low"),
                stop("medium", 0, 0, "medium"),
                stop("high", 0, 0, "high")));

        assertTrue(response.priorityUsed());
        assertTrue(response.changed());
        // High priority moves earlier; this costs extra road distance and fuel.
        assertTrue(response.order().indexOf("high") < 2);
        assertTrue(response.optimized().distanceMeters() > response.original().distanceMeters());
        assertNotNull(response.tradeoff());
        assertTrue(response.tradeoff().contains("Priority trade-off"));
        assertTrue(response.tradeoff().contains("more road distance"));
        assertTrue(response.tradeoff().contains("more estimated fuel cost"));
        assertTrue(response.optimized().fuelAmount() > response.original().fuelAmount());
        assertTrue(response.optimized().energyCost() > response.original().energyCost());
    }

    @Test
    void highPriorityFarAwayDoesNotForceAnInefficientRoute() {
        OptimizationService service = serviceFor(new double[][] {
                {0, 0}, {50000, 0}, {1000, 0}, {2000, 0},
        });
        OptimizeResponse response = service.optimize(request(
                stop("far-high", 0, 0, "high"),
                stop("low", 0, 0, "low"),
                stop("low2", 0, 0, "low")));

        assertTrue(response.priorityUsed());
        assertEquals("far-high", response.order().get(2));
        assertTrue(response.optimized().distanceMeters() < response.original().distanceMeters());
    }

    @Test
    void optimizationWorksWithoutFuelDetails() {
        OptimizationService service = serviceFor(new double[][] {
                {0, 0}, {10000, 0}, {1000, 1000}, {10000, 10000},
        });
        OptimizeRequest withoutFuel = new OptimizeRequest(
                new LatLng(0, 0),
                List.of(
                        stop("a", 0, 0, null),
                        stop("b", 0, 0, null),
                        stop("c", 0, 0, null)),
                "four_wheeler",
                null,
                null,
                null,
                "INR",
                null);
        OptimizeResponse response = service.optimize(withoutFuel);

        assertTrue(response.changed());
        assertEquals(List.of("b", "a", "c"), response.order());
        assertNull(response.energy());
        assertEquals("", response.optimized().fuelUnit());
        assertEquals(0.0, response.optimized().fuelAmount(), 1e-9);
        assertEquals(0.0, response.optimized().energyCost(), 1e-9);
        assertTrue(response.note().contains("No fuel details were entered"));
    }

    @Test
    void mediumOnlyBehavesLikeBalancedOptimization() {
        OptimizationService service = serviceFor(new double[][] {
                {0, 0}, {10000, 0}, {1000, 1000}, {10000, 10000},
        });
        OptimizeResponse response = service.optimize(request(
                stop("a", 0, 0, "medium"),
                stop("b", 0, 0, "medium"),
                stop("c", 0, 0, "medium")));

        assertFalse(response.priorityUsed());
        assertNull(response.tradeoff());
        assertTrue(response.changed());
    }
}
