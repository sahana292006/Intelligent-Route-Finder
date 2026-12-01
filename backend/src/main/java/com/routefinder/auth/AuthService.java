package com.routefinder.auth;

import com.routefinder.auth.dto.AuthResponse;
import com.routefinder.auth.dto.LoginRequest;
import com.routefinder.auth.dto.RegisterRequest;
import com.routefinder.auth.dto.RegisterResponse;
import com.routefinder.auth.dto.UserResponse;
import com.routefinder.error.DuplicateEmailException;
import com.routefinder.error.InvalidCredentialsException;
import com.routefinder.security.JwtService;
import com.routefinder.user.User;
import com.routefinder.user.UserRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.Locale;

@Service
public class AuthService {

    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public AuthService(UserRepository userRepository, PasswordEncoder passwordEncoder, JwtService jwtService) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public RegisterResponse register(RegisterRequest request) {
        String email = normalizeEmail(request.email());

        if (userRepository.existsByEmail(email)) {
            throw new DuplicateEmailException("An account with this email already exists.");
        }

        User user = new User(
                request.fullName().trim(),
                email,
                passwordEncoder.encode(request.password()));

        User saved = userRepository.save(user);
        return new RegisterResponse("Your account is ready. Sign in to continue.", UserResponse.from(saved));
    }

    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest request) {
        String email = normalizeEmail(request.email());

        User user = userRepository.findByEmail(email).orElse(null);

        if (user == null) {
            // Hash a throwaway value so a missing account takes a similar amount of
            // time as a wrong password, which limits account enumeration.
            passwordEncoder.matches(request.password(), dummyHash());
            throw new InvalidCredentialsException();
        }

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new InvalidCredentialsException();
        }

        String token = jwtService.issueToken(user.getEmail(), request.rememberMe());
        return new AuthResponse(
                token,
                "Bearer",
                jwtService.ttlSeconds(request.rememberMe()),
                UserResponse.from(user));
    }

    @Transactional(readOnly = true)
    public UserResponse currentUser(String email) {
        return userRepository.findByEmail(email)
                .map(UserResponse::from)
                .orElseThrow(InvalidCredentialsException::new);
    }

    private static String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    /** A valid BCrypt hash used only to equalise timing on unknown emails. */
    private String dummyHash() {
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        return passwordEncoder.encode(new String(java.util.Base64.getEncoder().encode(bytes)));
    }
}
