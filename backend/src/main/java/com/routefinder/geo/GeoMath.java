package com.routefinder.geo;

import java.util.List;

/**
 * Small geodesy helpers used by the road-condition simulation. They only do
 * geometry on coordinates the routing engine returned; they never invent a
 * road or a travel time.
 */
final class GeoMath {

    static final double EARTH_RADIUS_METRES = 6371008.8;

    private GeoMath() {
    }

    static double toRadians(double degrees) {
        return degrees * Math.PI / 180.0;
    }

    static double toDegrees(double radians) {
        return radians * 180.0 / Math.PI;
    }

    /** Great-circle distance in metres between two points. */
    static double distance(LatLng a, LatLng b) {
        if (a == null || b == null) return Double.POSITIVE_INFINITY;
        double dLat = toRadians(b.lat() - a.lat());
        double dLon = toRadians(b.lon() - a.lon());
        double lat1 = toRadians(a.lat());
        double lat2 = toRadians(b.lat());
        double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * EARTH_RADIUS_METRES * Math.asin(Math.min(1, Math.sqrt(h)));
    }

    /** Bearing in radians clockwise from north from one point to another. */
    static double bearing(LatLng from, LatLng to) {
        double lat1 = toRadians(from.lat());
        double lat2 = toRadians(to.lat());
        double dLon = toRadians(to.lon() - from.lon());
        double y = Math.sin(dLon) * Math.cos(lat2);
        double x = Math.cos(lat1) * Math.sin(lat2)
                - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        return Math.atan2(y, x);
    }

    /** A point `metres` away from `origin` along a bearing (radians from north). */
    static LatLng destination(LatLng origin, double bearingRadians, double metres) {
        double angular = metres / EARTH_RADIUS_METRES;
        double lat1 = toRadians(origin.lat());
        double lon1 = toRadians(origin.lon());
        double lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular)
                + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearingRadians));
        double lon2 = lon1 + Math.atan2(
                Math.sin(bearingRadians) * Math.sin(angular) * Math.cos(lat1),
                Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2));
        return new LatLng(toDegrees(lat2), toDegrees(lon2));
    }

    /** Local east/north metres of `point` relative to `origin` (city scale). */
    static double[] localMetres(LatLng point, LatLng origin) {
        double x = toRadians(point.lon() - origin.lon())
                * Math.cos(toRadians(origin.lat())) * EARTH_RADIUS_METRES;
        double y = toRadians(point.lat() - origin.lat()) * EARTH_RADIUS_METRES;
        return new double[] { x, y };
    }

    /** Total length of a coordinate line in metres. */
    static double polylineLength(List<LatLng> line) {
        if (line == null || line.size() < 2) return 0;
        double total = 0;
        for (int i = 0; i < line.size() - 1; i += 1) {
            total += distance(line.get(i), line.get(i + 1));
        }
        return total;
    }

    /** The point `metres` along a coordinate line, with its local heading. */
    record Along(LatLng point, double headingRadians) {
    }

    static Along pointAlongPolyline(List<LatLng> line, double metres) {
        if (line == null || line.isEmpty()) return null;
        if (line.size() == 1) return new Along(line.get(0), 0);
        double remaining = Math.max(0, metres);
        for (int i = 0; i < line.size() - 1; i += 1) {
            LatLng from = line.get(i);
            LatLng to = line.get(i + 1);
            double segment = distance(from, to);
            if (segment >= remaining && segment > 0) {
                double ratio = remaining / segment;
                LatLng point = new LatLng(
                        from.lat() + (to.lat() - from.lat()) * ratio,
                        from.lon() + (to.lon() - from.lon()) * ratio);
                return new Along(point, bearing(from, to));
            }
            remaining -= segment;
        }
        int last = line.size() - 1;
        return new Along(line.get(last), bearing(line.get(last - 1), line.get(last)));
    }

    /** Distance from a point to a straight segment (metres). */
    static double distanceToSegment(LatLng point, LatLng a, LatLng b) {
        double[] origin = localMetres(point, point);
        double[] ax = localMetres(a, point);
        double[] bx = localMetres(b, point);
        double dx = bx[0] - ax[0];
        double dy = bx[1] - ax[1];
        double lengthSq = dx * dx + dy * dy;
        double t = lengthSq == 0 ? 0
                : Math.max(0, Math.min(1, (-(ax[0] - origin[0]) * dx - (ax[1] - origin[1]) * dy) / lengthSq));
        double x = ax[0] + t * dx - origin[0];
        double y = ax[1] + t * dy - origin[1];
        return Math.hypot(x, y);
    }

    /** Closest route point on a line, with its distance and the road heading there. */
    record Nearest(LatLng point, double distanceMeters, double headingRadians, int segmentIndex) {
    }

    static Nearest nearestOnPolyline(LatLng point, List<LatLng> line) {
        if (line == null || line.isEmpty()) return null;
        if (line.size() == 1) {
            return new Nearest(line.get(0), distance(line.get(0), point), 0, 0);
        }
        Nearest best = null;
        for (int i = 0; i < line.size() - 1; i += 1) {
            LatLng a = line.get(i);
            LatLng b = line.get(i + 1);
            double[] origin = localMetres(point, point);
            double[] pa = localMetres(a, point);
            double[] pb = localMetres(b, point);
            double dx = pb[0] - pa[0];
            double dy = pb[1] - pa[1];
            double lengthSq = dx * dx + dy * dy;
            double t = lengthSq == 0 ? 0
                    : Math.max(0, Math.min(1, (-(pa[0] - origin[0]) * dx - (pa[1] - origin[1]) * dy) / lengthSq));
            double x = pa[0] + t * dx - origin[0];
            double y = pa[1] + t * dy - origin[1];
            double metres = Math.hypot(x, y);
            if (best == null || metres < best.distanceMeters()) {
                double lat = a.lat() + (b.lat() - a.lat()) * t;
                double lon = a.lon() + (b.lon() - a.lon()) * t;
                best = new Nearest(new LatLng(lat, lon), metres, bearing(a, b), i);
            }
        }
        return best;
    }

    /**
     * Fraction (0..1) of a short coordinate segment that lies inside the circle
     * around `centre` with `radiusMeters`. Used to measure simulated road time.
     */
    static double insideFraction(LatLng a, LatLng b, LatLng centre, double radiusMeters) {
        if (radiusMeters <= 0) return 0;
        double[] pa = localMetres(a, centre);
        double[] pb = localMetres(b, centre);
        double dx = pb[0] - pa[0];
        double dy = pb[1] - pa[1];
        double aq = dx * dx + dy * dy;
        double bq = 2 * (pa[0] * dx + pa[1] * dy);
        double cq = pa[0] * pa[0] + pa[1] * pa[1] - radiusMeters * radiusMeters;
        if (aq < 1e-9) {
            return cq <= 0 ? 1 : 0;
        }
        double disc = bq * bq - 4 * aq * cq;
        if (disc <= 0) return 0;
        double root = Math.sqrt(disc);
        double tLow = (-bq - root) / (2 * aq);
        double tHigh = (-bq + root) / (2 * aq);
        double low = Math.max(0, tLow);
        double high = Math.min(1, tHigh);
        if (high <= low) return 0;
        return high - low;
    }
}
