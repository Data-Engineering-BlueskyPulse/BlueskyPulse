package vn.blueskypulse.backend.modules.permission.service;

/** ADMIN and USER are the built-in roles of every workspace; anything else is custom. */
public enum RoleKind {
  ADMIN,
  USER,
  CUSTOM;

  public static RoleKind ofBuiltinCode(String builtinCode) {
    return builtinCode == null ? CUSTOM : valueOf(builtinCode);
  }
}
