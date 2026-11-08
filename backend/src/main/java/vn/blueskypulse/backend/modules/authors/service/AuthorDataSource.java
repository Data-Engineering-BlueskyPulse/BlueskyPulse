package vn.blueskypulse.backend.modules.authors.service;

import vn.blueskypulse.backend.modules.authors.dto.AuthorAnalyticsDtos.*;

public interface AuthorDataSource {
  Descriptor describe();

  Catalogue catalogue();

  Ranking ranking(AuthorQuery query);

  Series series(AuthorQuery query);
}
