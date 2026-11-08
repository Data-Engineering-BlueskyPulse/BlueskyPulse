package vn.blueskypulse.backend.modules.posts.service;

import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

public final class UnavailableTopPostsDataSource implements TopPostsDataSource {
  public Descriptor describe() {
    return new Descriptor(false, null, null, null);
  }

  public Catalogue catalogue() {
    throw unavailable();
  }

  public Ranking ranking(TopPostsQuery query) {
    throw unavailable();
  }

  public Detail detail(TopPostsQuery query, String subjectUri) {
    throw unavailable();
  }

  private ApiException unavailable() {
    return new ApiException(
        409, "SOURCE_NOT_CONNECTED", "The shared top posts source is not connected.");
  }
}
