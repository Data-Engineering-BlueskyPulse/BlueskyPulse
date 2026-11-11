package vn.blueskypulse.backend.modules.activityhours.service;

import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;

public interface ActivityHourDataSource {
  SourceDescriptor describe();

  Catalogue catalogue();

  ActivityHourSnapshot load(ActivityHourQuery query);
}
