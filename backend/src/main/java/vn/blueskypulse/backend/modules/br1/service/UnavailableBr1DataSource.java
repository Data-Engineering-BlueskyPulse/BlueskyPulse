package vn.blueskypulse.backend.modules.br1.service;

import java.util.*;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.br1.dto.Br1Dtos.*;

public class UnavailableBr1DataSource implements Br1DataSource {
  public Descriptor describe() {
    return new Descriptor(false, null, null, null);
  }

  private ApiException unavailable() {
    return new ApiException(409, "SOURCE_NOT_CONNECTED", "No data source connected.");
  }

  public List<Label> labels(String k) {
    throw unavailable();
  }

  public List<Series> series(Br1Query q, List<String> l) {
    throw unavailable();
  }

  public List<Rank> top(Br1Query q, int n) {
    throw unavailable();
  }

  public Evidence evidence(Br1Query q, String l, int o, int n) {
    throw unavailable();
  }
}
