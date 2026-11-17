"""Check BR4 event-time totals, window distincts, ratios and retries in ClickHouse."""

import json
import os
from collections import defaultdict
from datetime import datetime
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.config import MODULE_ROOT, Settings

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_STORAGE_TESTS") != "1",
    reason="Set PROCESSING_STORAGE_TESTS=1 with ClickHouse available",
)


def test_language_rollups_windows_distincts_and_retry(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_br4_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    client = ClickHouseClient(base.model_copy(update={"clickhouse_database": database}))
    monkeypatch.setattr(cli, "Settings", lambda: client.settings)
    posts = []
    for key, author, lang, time, tags, topics in [
        ("p1", "a", "vi", "10:00:00.123456", ["spark", "kafka"], ["tech", "other"]),
        ("p2", "a", "vi", "10:01:00.000000", [], ["tech"]),
        ("p3", "b", "en", "10:02:00.000000", ["spark"], ["other"]),
        ("p4", "c", None, "10:03:00.000000", [], []),
        ("p5", "d", "", "10:04:00.000000", ["kafka"], ["tech"]),
        ("p6", "a", "vi", "11:00:00.000000", ["spark"], ["tech"]),
    ]:
        posts.append(dict(record_uri=f"at://did:plc:{author}/app.bsky.feed.post/{key}", operation="create",
                          author_did=f"did:plc:{author}", lang=lang, event_time=f"2026-11-03T{time}Z",
                          post_created_at=f"2026-11-03T{time}Z", text_raw=key, text_match=key,
                          hashtags=tags, topic_ids=topics))
    remote = dict(record_uri="at://did:plc:remote/app.bsky.feed.post/remote", author_did="did:plc:remote",
                  post_created_at="2020-01-01T00:00:00Z", text_raw="Remote", lang="en",
                  hashtags=["spark"], topic_ids=["tech"])
    unknown = {**remote, "record_uri": "at://did:plc:missinglang/app.bsky.feed.post/known",
               "lang": "unknown", "hashtags": [], "topic_ids": []}
    interactions = []
    for number, (target, kind, time) in enumerate([
        (posts[0], "like", "10:00:59.999999"), (posts[0], "reply", "10:01:00.000000"),
        (posts[0], "quote", "10:02:00.000000"), (remote, "reply", "10:03:00.000000"),
        (remote, "like", "11:00:00.000000"), (posts[1], "repost", "10:04:00.000000"),
        (unknown, "like", "10:05:00.000000"), (posts[0], "like", "11:05:00.000000"),
        (posts[0], "reply", "09:59:59.999999"),
    ]):
        interactions.append(dict(source_record_uri=f"at://did:plc:a/app.bsky.feed.post/activity-{number}",
            operation="create", interaction_type=kind, actor_did="did:plc:a", subject_uri=target["record_uri"],
            event_time=f"2026-11-03T{time}Z", subject_author_did=target["author_did"],
            subject_created_at=target["post_created_at"], subject_text=target["text_raw"], subject_lang=target["lang"],
            subject_hashtags=target["hashtags"], subject_topic_ids=target["topic_ids"],
            ingest_time="2026-11-16T03:05:00.654321Z"))

    def initialize():
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "init-clickhouse"])
        cli.main()

    def select(query, **params):
        return [json.loads(line) for line in client.execute(query + " FORMAT JSONEachRow", **params).splitlines()]

    # Independent set-based oracle; never sum per-bucket distinct counts for a window.
    events = [(p, True, "") for p in posts]
    events += [({"record_uri": r["subject_uri"], "author_did": r["subject_author_did"],
                 "lang": r["subject_lang"], "event_time": r["event_time"],
                 "hashtags": r["subject_hashtags"], "topic_ids": r["subject_topic_ids"]}, False,
                r["interaction_type"]) for r in interactions]

    def expected(scope="", bucket_format=None, lower="", upper="z"):
        groups = defaultdict(lambda: dict(new_post_count=0, posts=set(), authors=set(), interaction_count=0, responded=set()))
        for event, is_post, kind in events:
            if not lower <= event["event_time"] < upper:
                continue
            lang = event["lang"] or "unknown"
            bucket = datetime.fromisoformat(event["event_time"].replace("Z", "+00:00")).strftime(bucket_format) if bucket_format else ""
            for label in event[scope] if scope else [""]:
                group = groups[(label, lang, bucket)]
                group["new_post_count"] += int(is_post)
                group["posts"].add(event["record_uri"])
                group["authors"].add(event["author_did"])
                group["interaction_count"] += int(not is_post)
                if kind in ("reply", "quote"):
                    group["responded"].add(event["record_uri"])
        return {key: dict(new_post_count=g["new_post_count"], active_post_count=len(g["posts"]),
                          active_authors=len(g["authors"]), interaction_count=g["interaction_count"],
                          posts_with_response=len(g["responded"])) for key, g in groups.items()}

    stats = ("sumMerge(new_post_count_state) AS new_post_count, uniqExactMerge(active_post_count_state) AS active_post_count, "
             "uniqExactMerge(author_count_state) AS active_authors, sumMerge(interaction_count_state) AS interaction_count, "
             "uniqExactMerge(responded_post_count_state) AS posts_with_response")
    try:
        initialize()
        initialize()
        data = ("\n".join(json.dumps(p) for p in posts) + "\n").encode()
        for _ in range(2):
            client.execute("INSERT INTO post_changes FORMAT JSONEachRow", data, date_time_input_format="best_effort",
                           insert_deduplication_token="br4:posts", deduplicate_insert="enable",
                           deduplicate_blocks_in_dependent_materialized_views="1")
            client.insert_interaction_rows(interactions[:-1], "br4:current")
            client.insert_interaction_rows(interactions[-1:], "br4:late")
        initialize()
        assert int(client.execute("SELECT count() FROM post_changes")) == len(posts)
        assert int(client.execute("SELECT count() FROM interaction_changes")) == len(interactions)
        for grain, fmt in [("minute", "%Y-%m-%d %H:%M:00"), ("hour", "%Y-%m-%d %H:00:00")]:
            for scope, suffix, dimension in [("", "", ""), ("topic_ids", "_topic", "topic_id"),
                                             ("hashtags", "_hashtag", "hashtag")]:
                table = f"language{suffix}_{grain}"
                prefix = dimension + ", " if dimension else ""
                fields = "uniqExactMerge(active_post_count_state) AS active_post_count" if scope == "hashtags" else stats
                result = select(f"SELECT {prefix}lang, bucket_time, {fields} FROM {table} "
                                f"GROUP BY {prefix}lang, bucket_time")
                wanted = expected(scope, fmt)
                if scope == "hashtags":
                    wanted = {key: {"active_post_count": value["active_post_count"]} for key, value in wanted.items()}
                assert {(r.get(dimension, ""), r["lang"], r["bucket_time"]):
                        {k: int(v) for k, v in r.items() if k not in (dimension, "lang", "bucket_time")}
                        for r in result} == wanted
                client.execute(f"OPTIMIZE TABLE {table} FINAL")

        directory = MODULE_ROOT.parent / "clickhouse" / "queries"
        windows = [("10:00:00", "11:00:00"), ("10:00:00", "12:00:00")]
        for start, end in windows:
            params = dict(param_date_from="2026-11-03 " + start, param_date_to="2026-11-03 " + end)
            for scope, name, topic in [("", "br4_compare_languages", ""), ("topic_ids", "br4_compare_topic_languages", "tech")]:
                template = (directory / (name + ".sql")).read_text()
                wanted = {lang: counts for (label, lang, _), counts in expected(
                    scope, lower="2026-11-03T" + start, upper="2026-11-03T" + end).items() if label == topic}
                for grain in ("minute", "hour"):
                    query = template.replace("_minute", "_" + grain)
                    result = select(query, **params, param_topic_id=topic)
                    assert [r["lang"] for r in result] == sorted(wanted, key=lambda lang: (-wanted[lang]["interaction_count"], lang))
                    for row in result:
                        counts = wanted[row["lang"]]
                        assert {k: int(row[k]) for k in counts} == counts
                        assert row["avg_interaction_per_active_post"] == pytest.approx(counts["interaction_count"] / counts["active_post_count"])
                        assert row["response_rate"] == pytest.approx(counts["posts_with_response"] / counts["active_post_count"])
                    assert select(query, **{**params, "param_date_to": params["param_date_from"]}, param_topic_id=topic) == []
                    if topic:
                        assert select(query, **params, param_topic_id="missing") == []
            for grain in ("minute", "hour"):
                query = (directory / "br4_top_hashtags.sql").read_text().replace("_minute", "_" + grain)
                wanted = expected("hashtags", lower="2026-11-03T" + start, upper="2026-11-03T" + end)
                result = select(query, **params, param_lang="vi", param_top_n="10")
                assert [(r["hashtag"], int(r["active_post_count"])) for r in result] == sorted(
                    [(label, counts["active_post_count"]) for (label, lang, _), counts in wanted.items() if lang == "vi"],
                    key=lambda item: (-item[1], item[0]))
                assert select(query, **params, param_lang="vi", param_top_n="1") == result[:1]
            for scope, name, topic in [("", "br4_language_hourly", ""), ("topic_ids", "br4_topic_language_hourly", "tech")]:
                result = select((directory / (name + ".sql")).read_text(), **params, param_topic_id=topic)
                wanted = expected(scope, "%Y-%m-%d %H:00:00", "2026-11-03T" + start, "2026-11-03T" + end)
                assert {(r["lang"], r["bucket_time"]): (int(r["new_post_count"]), int(r["interaction_count"])) for r in result} == {
                    (lang, bucket): (counts["new_post_count"], counts["interaction_count"])
                    for (label, lang, bucket), counts in wanted.items() if label == topic}
    finally:
        admin.execute(f"DROP DATABASE {database}")
