package vn.blueskypulse.backend.modules.member.service;

import java.util.UUID;
import vn.blueskypulse.backend.common.exception.ApiException;

/** Malformed ids are reported like missing ones, so ids from other workspaces stay unconfirmed. */
public final class ResourceIds {
  private ResourceIds() {}

  public static UUID parseOrNotFound(String value, ApiException notFound) {
    try {
      return UUID.fromString(value);
    } catch (IllegalArgumentException e) {
      throw notFound;
    }
  }
}
