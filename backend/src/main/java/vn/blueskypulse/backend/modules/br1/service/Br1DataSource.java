package vn.blueskypulse.backend.modules.br1.service;

import java.util.*;
import vn.blueskypulse.backend.modules.br1.dto.Br1Dtos.*;

public interface Br1DataSource {
  Descriptor describe();

  List<Label> labels(String kind);

  List<Series> series(Br1Query query, List<String> labels);

  List<Rank> top(Br1Query query, int topN);

  Evidence evidence(Br1Query query, String label, int offset, int limit);
}
