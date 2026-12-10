package com.routefinder.profile;

import com.routefinder.auth.dto.UserResponse;
import com.routefinder.error.InvalidCredentialsException;
import com.routefinder.geo.FuelType;
import com.routefinder.geo.GeoBadRequestException;
import com.routefinder.geo.TravelMode;
import com.routefinder.user.User;
import com.routefinder.user.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProfileService {

    private final UserRepository userRepository;

    public ProfileService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    /**
     * Updates the name, phone and saved vehicle preference of the account
     * identified by the bearer token. Email and password are left untouched.
     */
    @Transactional
    public UserResponse update(String email, UpdateProfileRequest request) {
        User user = userRepository.findByEmail(email).orElseThrow(InvalidCredentialsException::new);

        user.setFullName(request.fullName().trim());

        String phone = request.phone() == null ? "" : request.phone().trim();
        user.setPhone(phone.isEmpty() ? null : phone);

        saveVehiclePreference(user, request);

        return UserResponse.from(userRepository.save(user));
    }

    /**
     * The saved preference is all-or-nothing: an unknown mode or fuel is refused
     * instead of being stored, and a motor vehicle needs its own efficiency and
     * price. Walking needs neither.
     */
    private static void saveVehiclePreference(User user, UpdateProfileRequest request) {
        if (request.defaultMode() == null || request.defaultMode().isBlank()) {
            user.setDefaultMode(null);
            user.setDefaultFuel(null);
            user.setDefaultEfficiency(null);
            user.setDefaultPrice(null);
            return;
        }

        TravelMode mode = TravelMode.from(request.defaultMode())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid vehicle type."));

        if (!mode.needsFuel()) {
            user.setDefaultMode(mode.key());
            user.setDefaultFuel(null);
            user.setDefaultEfficiency(null);
            user.setDefaultPrice(null);
            return;
        }

        FuelType fuel = FuelType.from(request.defaultFuel())
                .orElseThrow(() -> new GeoBadRequestException("Choose a valid fuel type for this vehicle."));
        if (!mode.fuels().contains(fuel)) {
            throw new GeoBadRequestException(
                    fuel.label() + " is not a fuel for a " + mode.label().toLowerCase() + ".");
        }

        Double efficiency = request.defaultEfficiency();
        if (efficiency == null || efficiency.isNaN() || efficiency <= 0 || efficiency > 200) {
            throw new GeoBadRequestException(
                    "Enter your vehicle's efficiency in " + fuel.efficiencyUnit() + " (200 or less).");
        }

        Double price = request.defaultPrice();
        if (price == null || price.isNaN() || price <= 0 || price > 10_000) {
            throw new GeoBadRequestException(
                    "Enter the " + fuel.label().toLowerCase() + " price per "
                            + fuel.priceUnit() + " (10000 or less).");
        }

        user.setDefaultMode(mode.key());
        user.setDefaultFuel(fuel.key());
        user.setDefaultEfficiency(efficiency);
        user.setDefaultPrice(price);
    }
}
