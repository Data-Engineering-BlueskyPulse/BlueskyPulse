package vn.blueskypulse.backend.modules.languages.service;

import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;

public final class UnavailableLanguageDataSource implements LanguageDataSource {
  public Descriptor describe() {
    return new Descriptor(false, null, null, null);
  }

  public Catalogue catalogue() {
    throw unavailable();
  }

  public Comparison compare(LanguageQuery query) {
    throw unavailable();
  }

  public Series series(LanguageQuery query) {
    throw unavailable();
  }

  public TopHashtags topHashtags(LanguageQuery query) {
    throw unavailable();
  }

  private ApiException unavailable() {
    return new ApiException(
        409, "SOURCE_NOT_CONNECTED", "The shared language source is not connected.");
  }
}
