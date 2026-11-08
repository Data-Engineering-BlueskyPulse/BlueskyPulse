package vn.blueskypulse.backend.modules.authors.service;

import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.authors.dto.AuthorAnalyticsDtos.*;

public final class UnavailableAuthorDataSource implements AuthorDataSource {
  public Descriptor describe() {
    return new Descriptor(false, null, null, null);
  }

  public Catalogue catalogue() {
    throw unavailable();
  }

  public Ranking ranking(AuthorQuery query) {
    throw unavailable();
  }

  public Series series(AuthorQuery query) {
    throw unavailable();
  }

  private ApiException unavailable() {
    return new ApiException(
        409, "SOURCE_NOT_CONNECTED", "The shared author source is not connected.");
  }
}
