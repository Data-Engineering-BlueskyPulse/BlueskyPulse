package vn.blueskypulse.backend.modules.analytics.clickhouse;

import java.time.Clock;
import org.springframework.stereotype.Component;
import vn.blueskypulse.backend.modules.catalogue.repository.CatalogueRepository;

/** What every live source needs: the analytics store, the shared catalogue and the clock. */
@Component
public record LiveAnalytics(
    ClickHouseClient clickHouse, CatalogueRepository catalogue, Clock clock) {}
