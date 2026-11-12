package vn.blueskypulse.backend.modules.user.dto;

import java.util.UUID;

public record UserDto(UUID id, String email, String display_name) {}
