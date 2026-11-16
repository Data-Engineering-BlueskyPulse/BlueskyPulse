package vn.blueskypulse.backend.modules.posts.service;

import static vn.blueskypulse.backend.modules.analytics.clickhouse.ClickHouseValues.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import vn.blueskypulse.backend.common.exception.ApiException;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveAnalytics;
import vn.blueskypulse.backend.modules.analytics.clickhouse.LiveLabels;
import vn.blueskypulse.backend.modules.analytics.clickhouse.SourceBounds;
import vn.blueskypulse.backend.modules.analytics.clickhouse.TimeBucket;
import vn.blueskypulse.backend.modules.analytics.dto.SourceDescriptor;
import vn.blueskypulse.backend.modules.posts.dto.TopPostsDtos.*;

/**
 * Posts ranked by weighted interactions received in the window, self-engagement included. The
 * ranking comes from the interaction rollups, which hold post URIs; author and text are looked up
 * for those few URIs only, so no query reads the normalized interaction table.
 */
public class ClickHouseTopPostsDataSource implements TopPostsDataSource {
  /** Interaction rollup of one scope; table and column names are constants, never input. */
  private record Rollup(String table, String labelColumn) {
    static Rollup of(String scope) {
      return switch (scope) {
        case "topic" -> new Rollup("post_interaction_by_topic", "topic_id");
        case "hashtag" -> new Rollup("post_interaction_by_hashtag", "hashtag");
        default -> new Rollup("post_interaction", null);
      };
    }

    String table(boolean wholeHours) {
      return table + (wholeHours ? "_hour" : "_minute");
    }
  }

  private static final String RANKED_COLUMNS =
      """
      SELECT subject_uri,
             sumMergeIf(interaction_count_state, interaction_type = 'like') AS likes,
             sumMergeIf(interaction_count_state, interaction_type = 'repost') AS reposts,
             sumMergeIf(interaction_count_state, interaction_type = 'reply') AS replies,
             sumMergeIf(interaction_count_state, interaction_type = 'quote') AS quotes,
             likes * {weight_like:UInt32} + reposts * {weight_repost:UInt32}
               + replies * {weight_reply:UInt32} + quotes * {weight_quote:UInt32} AS score
      """;

  private final LiveAnalytics live;
  private final PostPreviews postPreviews;
  private final SourceBounds bounds;

  public ClickHouseTopPostsDataSource(LiveAnalytics live, PostPreviews postPreviews) {
    this.live = live;
    this.postPreviews = postPreviews;
    this.bounds =
        new SourceBounds(
            live.clickHouse(), live.clock(), "bucket_time", List.of("post_interaction_minute"));
  }

  @Override
  public SourceDescriptor describe() {
    return bounds.describe();
  }

  @Override
  public Catalogue catalogue() {
    return new Catalogue(
        LiveLabels.asLabels(topicNames(), Label::new),
        LiveLabels.asLabels(hashtagNames(), Label::new));
  }

  @Override
  public Ranking ranking(TopPostsQuery query) {
    requireLabel(query);
    var parameters = parameters(query);
    parameters.put("top_n", String.valueOf(query.topN()));
    String sql =
        RANKED_COLUMNS
            + matching(query, "")
            + "GROUP BY subject_uri ORDER BY score DESC, subject_uri ASC LIMIT {top_n:UInt32}";
    var rows = live.clickHouse().query(sql, parameters);
    var previews = postPreviews.load(rows.stream().map(row -> text(row, "subject_uri")).toList());
    return new Ranking(
        new Scope(query.scope(), query.label()),
        query.weights(),
        query.topN(),
        rows.stream().map(row -> rankedPost(row, query.weights(), previews)).toList());
  }

  @Override
  public Detail detail(TopPostsQuery query, String subjectUri) {
    requireLabel(query);
    var parameters = parameters(query);
    parameters.put("subject_uri", subjectUri);
    String sql =
        RANKED_COLUMNS
            + matching(query, "AND subject_uri = {subject_uri:String}\n")
            + "GROUP BY subject_uri";
    var rows = live.clickHouse().query(sql, parameters);
    if (rows.isEmpty())
      throw new ApiException(
          404, "POST_NOT_FOUND", "Post not found in the selected window and scope.");
    RankedPost item =
        rankedPost(rows.get(0), query.weights(), postPreviews.load(List.of(subjectUri)));
    return new Detail(
        new Scope(query.scope(), query.label()),
        query.weights(),
        item,
        query.weights().contributions(item.counts()));
  }

  private static String matching(TopPostsQuery query, String extraCondition) {
    Rollup rollup = Rollup.of(query.scope());
    boolean wholeHours = TimeBucket.isWholeHours(query.window().from(), query.window().to());
    return """
        FROM %s
        WHERE bucket_time >= {date_from:DateTime('UTC')}
          AND bucket_time < {date_to:DateTime('UTC')}
        %s%s"""
        .formatted(
            rollup.table(wholeHours),
            rollup.labelColumn() == null
                ? ""
                : "AND " + rollup.labelColumn() + " = {label:String}\n",
            extraCondition);
  }

  private static Map<String, String> parameters(TopPostsQuery query) {
    var parameters = new HashMap<String, String>();
    parameters.put("date_from", dateTime(query.window().from()));
    parameters.put("date_to", dateTime(query.window().to()));
    if (!query.scope().equals("all")) parameters.put("label", query.label());
    parameters.put("weight_like", String.valueOf(query.weights().like()));
    parameters.put("weight_repost", String.valueOf(query.weights().repost()));
    parameters.put("weight_reply", String.valueOf(query.weights().reply()));
    parameters.put("weight_quote", String.valueOf(query.weights().quote()));
    return parameters;
  }

  private RankedPost rankedPost(JsonNode row, Weights weights, Map<String, Preview> previews) {
    var counts =
        new Counts(
            number(row, "likes"),
            number(row, "reposts"),
            number(row, "replies"),
            number(row, "quotes"));
    Preview preview = previews.get(text(row, "subject_uri"));
    return new RankedPost(
        text(row, "subject_uri"),
        counts.likes(),
        counts.reposts(),
        counts.replies(),
        counts.quotes(),
        weights.contributions(counts).total(),
        preview == null
            ? "missing"
            : preview.text() == null || preview.handle() == null || preview.display_name() == null
                ? "partial"
                : "available",
        preview);
  }

  private void requireLabel(TopPostsQuery query) {
    if (query.scope().equals("all")) return;
    var names = query.scope().equals("topic") ? topicNames() : hashtagNames();
    if (!names.containsKey(query.label()))
      throw new ApiException(404, "LABEL_NOT_FOUND", "Label not found.");
  }

  private Map<String, String> topicNames() {
    return LiveLabels.topics(live, "post_interaction_by_topic_hour", "topic_id");
  }

  private Map<String, String> hashtagNames() {
    return LiveLabels.hashtags(live, "post_interaction_by_hashtag_hour", "hashtag");
  }
}
