package vn.blueskypulse.backend.modules.posts.service;

import java.util.List;
import java.util.Map;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.Preview;

/** Author and text of posts by URI. A post that cannot be resolved is absent from the result. */
public interface PostPreviews {
  Map<String, Preview> load(List<String> uris);
}
