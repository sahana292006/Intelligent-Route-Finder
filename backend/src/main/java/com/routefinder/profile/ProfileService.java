package com.routefinder.profile;

import com.routefinder.auth.dto.UserResponse;
import com.routefinder.error.InvalidCredentialsException;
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
     * Updates only the name and phone of the account identified by the bearer token.
     * Email, password and any other column are left untouched.
     */
    @Transactional
    public UserResponse update(String email, UpdateProfileRequest request) {
        User user = userRepository.findByEmail(email).orElseThrow(InvalidCredentialsException::new);

        user.setFullName(request.fullName().trim());

        String phone = request.phone() == null ? "" : request.phone().trim();
        user.setPhone(phone.isEmpty() ? null : phone);

        return UserResponse.from(userRepository.save(user));
    }
}
