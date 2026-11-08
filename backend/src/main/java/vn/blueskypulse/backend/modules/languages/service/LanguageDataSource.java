package vn.blueskypulse.backend.modules.languages.service;

import vn.blueskypulse.backend.modules.languages.dto.LanguageAnalyticsDtos.*;

public interface LanguageDataSource {
  Descriptor describe();

  Catalogue catalogue();

  Comparison compare(LanguageQuery query);

  Series series(LanguageQuery query);

  TopHashtags topHashtags(LanguageQuery query);
}
