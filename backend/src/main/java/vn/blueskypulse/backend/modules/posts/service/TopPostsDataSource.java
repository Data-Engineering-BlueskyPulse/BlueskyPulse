package vn.blueskypulse.backend.modules.posts.service;

import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

public interface TopPostsDataSource {
  Descriptor describe();

  Catalogue catalogue();

  Ranking ranking(TopPostsQuery query);

  Detail detail(TopPostsQuery query, String subjectUri);
}
