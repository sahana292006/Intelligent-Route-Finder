package com.routefinder.navigation;

import com.routefinder.geo.LatLng;

import java.util.ArrayList;
import java.util.List;

/**
 * Valhalla shape decoder (encoded polyline, precision 6).
 *
 * <p>Valhalla always encodes shapes with six decimal places, not the five that
 * Google's polyline format uses, so the divisor is 1e6. A malformed shape gives
 * an empty list; the caller then reports a bad response instead of a wrong line.
 */
public final class Polyline6 {

    private Polyline6() {
    }

    public static List<LatLng> decode(String encoded) {
        List<LatLng> points = new ArrayList<>();
        if (encoded == null || encoded.isEmpty()) return points;

        long index = 0;
        long lat = 0;
        long lon = 0;
        long length = encoded.length();

        while (index < length) {
            long[] latResult = decodeValue(encoded, index);
            if (latResult == null) return new ArrayList<>();
            index = latResult[0];
            lat += latResult[1];

            long[] lonResult = decodeValue(encoded, index);
            if (lonResult == null) return new ArrayList<>();
            index = lonResult[0];
            lon += lonResult[1];

            points.add(new LatLng(lat / 1e6, lon / 1e6));
        }
        return points;
    }

    /** Returns {nextIndex, valueDelta} or null when the text is not a valid shape. */
    private static long[] decodeValue(String encoded, long start) {
        long index = start;
        long shift = 0;
        long result = 0;
        long b;
        do {
            if (index >= encoded.length()) return null;
            b = encoded.charAt((int) index) - 63L;
            if (b < 0) return null;
            index += 1;
            result |= (b & 0x1f) << shift;
            shift += 5;
        } while (b >= 0x20);
        long value = ((result & 1) != 0) ? ~(result >> 1) : (result >> 1);
        return new long[] { index, value };
    }
}
