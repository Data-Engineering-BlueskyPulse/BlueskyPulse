package vn.blueskypulse.backend.modules.activityhours.service;

import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;

public interface ActivityHourDataSource {
  Descriptor describe();

  Catalogue catalogue();

  ActivityHourSnapshot load(ActivityHourQuery query);
}
