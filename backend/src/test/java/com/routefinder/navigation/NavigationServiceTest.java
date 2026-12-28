package com.routefinder.navigation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.routefinder.geo.GeoBadRequestException;
import com.routefinder.geo.GeoServiceException;
import com.routefinder.geo.LatLng;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The normalisation from Valhalla's JSON to the navigation format the screen
 * uses. The engine itself is mocked, so these tests describe our own parsing.
 */
class NavigationServiceTest {

    private static final String SHAPE = "gmaqZosnxoC_m[wnMu`@R";
    private static final String TURN = "Turn left onto Hadadi Road.";

    private final ObjectMapper mapper = new ObjectMapper();
    private ValhallaClient client;
    private NavigationService service;
    private NavigationRequest request;

    @BeforeEach
    void setUp() {
        client = mock(ValhallaClient.class);
        NavigationProperties properties = new NavigationProperties();
        service = new NavigationService(client, properties, mapper);
        request = new NavigationRequest(
                new LatLng(14.45194, 75.91508),
                List.of(new NavigationStop("stop-1", "Hadadi Road", 14.4665, 75.9225)),
                "four_wheeler");
    }

    @Test
    void normalisesManeuversFromValhalla() throws Exception {
        when(client.postRoute(any())).thenReturn(trip());

        NavigationResponse response = service.route(request);

        // Valhalla reports kilometres; the screen gets metres.
        assertThat(response.distanceMeters()).isEqualTo(2401.0);
        assertThat(response.durationSeconds()).isEqualTo(606.3);
        assertThat(response.geometry()).hasSize(3);
        assertThat(response.maneuvers()).hasSize(2);
        assertThat(response.stopIds()).containsExactly("stop-1");
        assertThat(response.mode()).isEqualTo("four_wheeler");
        assertThat(response.engine()).contains("Valhalla");

        NavigationManeuver start = response.maneuvers().get(0);
        assertThat(start.typeName()).isEqualTo("start");
        assertThat(start.icon()).isEqualTo("straight");
        assertThat(start.instruction()).isEqualTo("Drive south on 2nd Main Road.");
        assertThat(start.verbalPre()).isEqualTo("Drive south on 2nd Main Road. Then Turn left.");
        assertThat(start.beginShapeIndex()).isZero();
        assertThat(start.location().lat()).isCloseTo(14.45194, org.assertj.core.data.Offset.offset(1e-6));

        NavigationManeuver turn = response.maneuvers().get(1);
        assertThat(turn.typeName()).isEqualTo("left");
        assertThat(turn.icon()).isEqualTo("left");
        assertThat(turn.instruction()).isEqualTo(TURN);
        assertThat(turn.verbalPost()).isNull();
        assertThat(turn.distanceMeters()).isEqualTo(320.0);
        assertThat(turn.streetNames()).containsExactly("Hadadi Road");
        assertThat(turn.roundaboutExit()).isNull();
        assertThat(turn.location().lat()).isCloseTo(14.4665, org.assertj.core.data.Offset.offset(1e-6));
    }

    @Test
    void roundaboutExitNumberIsKept() throws Exception {
        JsonNode root = trip();
        ((com.fasterxml.jackson.databind.node.ObjectNode) root.path("trip").path("legs").get(0)
                .path("maneuvers").get(1)).put("roundabout_exit_count", 2);
        when(client.postRoute(any())).thenReturn(root);

        NavigationResponse response = service.route(request);

        assertThat(response.maneuvers().get(1).roundaboutExit()).isEqualTo(2);
    }

    @Test
    void invalidResponseIsRejected() throws Exception {
        when(client.postRoute(any())).thenReturn(mapper.readTree("{\"error\":\"no trip\"}"));

        assertThatThrownBy(() -> service.route(request)).isInstanceOf(GeoServiceException.class);
    }

    @Test
    void shapeThatCannotBeReadIsRejected() throws Exception {
        JsonNode root = trip();
        ((com.fasterxml.jackson.databind.node.ObjectNode) root.path("trip").path("legs").get(0))
                .put("shape", "");
        when(client.postRoute(any())).thenReturn(root);

        assertThatThrownBy(() -> service.route(request)).isInstanceOf(GeoServiceException.class);
    }

    @Test
    void badCoordinatesAreRejectedBeforeAnyCall() {
        NavigationRequest broken = new NavigationRequest(
                new LatLng(120, 75.9),
                List.of(new NavigationStop("stop-1", null, 14.46, 75.92)),
                "four_wheeler");

        assertThatThrownBy(() -> service.route(broken)).isInstanceOf(GeoBadRequestException.class);
    }

    @Test
    void unknownModeIsRejected() {
        NavigationRequest broken = new NavigationRequest(
                new LatLng(14.45, 75.91),
                List.of(new NavigationStop("stop-1", null, 14.46, 75.92)),
                "spaceship");

        assertThatThrownBy(() -> service.route(broken)).isInstanceOf(GeoBadRequestException.class);
    }

    @Test
    void missingStopsAreRejected() {
        NavigationRequest broken = new NavigationRequest(
                new LatLng(14.45, 75.91), List.of(), "four_wheeler");

        assertThatThrownBy(() -> service.route(broken)).isInstanceOf(GeoBadRequestException.class);
    }

    private JsonNode trip() throws Exception {
        String json = """
                {
                  "trip": {
                    "summary": { "length": 2.401, "time": 606.271 },
                    "legs": [
                      {
                        "shape": "%s",
                        "maneuvers": [
                          {
                            "type": 1,
                            "instruction": "Drive south on 2nd Main Road.",
                            "verbal_pre_transition_instruction": "Drive south on 2nd Main Road. Then Turn left.",
                            "verbal_succinct_transition_instruction": "Turn left.",
                            "verbal_post_transition_instruction": "Continue for 20 meters.",
                            "street_names": ["2nd Main Road"],
                            "length": 2.081,
                            "time": 500.1,
                            "begin_shape_index": 0,
                            "end_shape_index": 1
                          },
                          {
                            "type": 15,
                            "instruction": "%s",
                            "verbal_pre_transition_instruction": "In 300 meters, turn left onto Hadadi Road.",
                            "street_names": ["Hadadi Road"],
                            "length": 0.32,
                            "time": 106.171,
                            "begin_shape_index": 1,
                            "end_shape_index": 2
                          }
                        ]
                      }
                    ]
                  }
                }
                """.formatted(SHAPE, TURN);
        return mapper.readTree(json);
    }
}
