package com.routefinder.navigation;

import com.routefinder.geo.LatLng;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Valhalla shapes use precision 6, not the usual 5. */
class Polyline6Test {

    /** Three Davangere points, encoded with six decimals. */
    private static final String SHAPE = "gmaqZosnxoC_m[wnMu`@R";

    @Test
    void decodesSixDecimalPlaces() {
        List<LatLng> points = Polyline6.decode(SHAPE);

        assertThat(points).hasSize(3);
        assertThat(points.get(0).lat()).isCloseTo(14.45194, org.assertj.core.data.Offset.offset(1e-6));
        assertThat(points.get(0).lon()).isCloseTo(75.91508, org.assertj.core.data.Offset.offset(1e-6));
        assertThat(points.get(1).lat()).isCloseTo(14.4665, org.assertj.core.data.Offset.offset(1e-6));
        assertThat(points.get(1).lon()).isCloseTo(75.9225, org.assertj.core.data.Offset.offset(1e-6));
        assertThat(points.get(2).lat()).isCloseTo(14.467039, org.assertj.core.data.Offset.offset(1e-6));
        assertThat(points.get(2).lon()).isCloseTo(75.92249, org.assertj.core.data.Offset.offset(1e-6));
    }

    @Test
    void emptyOrBrokenShapeGivesNoPoints() {
        assertThat(Polyline6.decode(null)).isEmpty();
        assertThat(Polyline6.decode("")).isEmpty();
        // A cut-off shape must not produce a half-decoded line.
        assertThat(Polyline6.decode("gmaqZ")).isEmpty();
    }
}
