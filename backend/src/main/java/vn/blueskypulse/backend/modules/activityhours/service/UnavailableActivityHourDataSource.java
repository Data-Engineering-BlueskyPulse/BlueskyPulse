package vn.blueskypulse.backend.modules.activityhours.service;

import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.activityhours.domain.ActivityHourSnapshot;
import vn.blueskypulse.backend.modules.activityhours.dto.ActivityHourDtos.*;

public final class UnavailableActivityHourDataSource implements ActivityHourDataSource {
  public Descriptor describe() {
    return new Descriptor(false, null, null, null);
  }

  public Catalogue catalogue() {
    throw unavailable();
  }

  public ActivityHourSnapshot load(ActivityHourQuery query) {
    throw unavailable();
  }

  private ApiException unavailable() {
    return new ApiException(
        409, "SOURCE_NOT_CONNECTED", "Activity coverage source is not connected.");
  }
}
