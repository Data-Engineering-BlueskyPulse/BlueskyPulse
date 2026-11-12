package vn.blueskypulse.backend.modules.posts.service;

import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

public interface TopPostsDataSource {
  SourceDescriptor describe();

  Catalogue catalogue();

  Ranking ranking(TopPostsQuery query);

  Detail detail(TopPostsQuery query, String subjectUri);
}
