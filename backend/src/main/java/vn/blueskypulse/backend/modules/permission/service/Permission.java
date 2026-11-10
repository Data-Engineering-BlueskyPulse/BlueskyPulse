package vn.blueskypulse.backend.modules.permission.service;

import java.util.Optional;

public enum Permission {
  ANALYTICS_READ("analytics.read"),
  EVIDENCE_READ("evidence.read"),
  WORKSPACE_READ("workspace.read"),
  WORKSPACE_UPDATE("workspace.update"),
  TOPICS_READ("topics.read"),
  TOPICS_MANAGE("topics.manage"),
  HASHTAGS_READ("hashtags.read"),
  HASHTAGS_MANAGE("hashtags.manage"),
  WATCHLISTS_READ("watchlists.read"),
  WATCHLISTS_MANAGE("watchlists.manage"),
  PERMISSIONS_READ("permissions.read"),
  PERMISSIONS_MANAGE("permissions.manage"),
  MEMBERS_READ("members.read"),
  MEMBERS_INVITE("members.invite"),
  MEMBERS_REMOVE("members.remove"),
  MEMBERS_ASSIGN_ROLE("members.assign_role");
  private final String code;

  Permission(String code) {
    this.code = code;
  }

  public String code() {
    return code;
  }

  public static Permission fromCode(String code) {
    return find(code).orElseThrow(() -> new IllegalArgumentException("Unknown permission"));
  }

  public static Optional<Permission> find(String code) {
    for (var p : values()) if (p.code.equals(code)) return Optional.of(p);
    return Optional.empty();
  }
}
