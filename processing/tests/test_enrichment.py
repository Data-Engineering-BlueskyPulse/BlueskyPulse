"""Durable hydration, URI batching, incomplete responses and recoverable writes."""

from unittest.mock import Mock

import pytest

from bluesky_processing.config import Settings
from bluesky_processing.enrichment import enrich_once, worker_lock
from bluesky_processing.enrichment_state import EnrichmentState
from bluesky_processing.interactions import post_metadata
from bluesky_processing.topics import TopicRule, TopicSnapshot


def settings_for(tmp_path, **changes):
    return Settings(_env_file=None, data_dir=tmp_path / "data", **changes)


def uri(key):
    return f"at://did:plc:author/app.bsky.feed.post/{key}"


def activity(offset, target, kind="like"):
    return {"source_record_uri": f"at://did:plc:actor/app.bsky.feed.{kind}/{offset}",
            "operation": "create", "actor_did": "did:plc:actor", "interaction_type": kind,
            "subject_uri": target, "event_time": "2026-11-02T03:00:00.123456+00:00",
            "kafka_topic": "test", "kafka_partition": 0, "kafka_offset": offset}


def post(target):
    return {"uri": target, "author": {"did": "did:plc:author"},
            "record": {"text": "Target", "createdAt": "2020-01-01T00:00:00Z", "tags": ["untracked", "spark"]},
            "likeCount": 99999}


def topics():
    return TopicSnapshot("2026-11-02T00:00:00Z", (TopicRule("tech", "Tech", (), ("untracked",)),))


def test_groups_uris_in_25_and_never_inserts_missing_metadata(tmp_path, appview_server):
    from bluesky_processing.appview import AppViewClient

    settings = settings_for(tmp_path, appview_url=appview_server.url)
    state = EnrichmentState(settings)
    rows = [activity(i, uri(str(i))) for i in range(26)] + [activity(26, uri("0"), "repost")]
    state.stage("run:0", rows, {"spark": [(0, None)]})
    appview = AppViewClient(settings)
    # Response order differs from request order; the final URI is absent.
    appview_server.posts.update({uri(str(i)): post(uri(str(i))) for i in range(25)})
    client = Mock()
    report = enrich_once(settings, state=state, appview=appview, client=client, topics=topics())
    assert [len(request) for request in appview_server.requests] == [25, 1]
    assert report["submitted_interactions"] == 26
    assert report["pending_interactions"] == report["pending_uris"] == 1
    submitted = [row for call in client.insert_interaction_rows.call_args_list for row in call.args[0]]
    assert all(row["subject_hashtags"] == ["spark"] and row["subject_topic_ids"] == ["tech"] for row in submitted)
    assert all(row["event_time"].startswith("2026") and row["subject_created_at"].startswith("2020") for row in submitted)
    assert len({row["source_record_uri"] for row in submitted}) == 26
    assert all(not any(name.startswith("kafka_") for name in row) for row in submitted)
    # Reopening state and retrying the Kafka batch cannot queue it a second time.
    restarted = EnrichmentState(settings)
    restarted.stage("run:0", rows, {})
    appview_server.posts[uri("25")] = post(uri("25"))
    assert enrich_once(settings, state=restarted, appview=appview, client=client, topics=topics())["submitted_interactions"] == 1
    assert restarted.counts()["pending_interactions"] == 0


def test_lost_insert_ack_reuses_frozen_chunk_and_canonical_metadata(tmp_path):
    settings = settings_for(tmp_path, clickhouse_batch_rows=1)
    state = EnrichmentState(settings)
    state.stage("run:0", [activity(0, uri("p")), activity(1, uri("p"))], {})
    state.remember([post_metadata(uri("p"), "did:plc:author", post(uri("p"))["record"], [])])
    appview = Mock()
    client = Mock()
    client.insert_interaction_rows.side_effect = RuntimeError("lost ack")
    with pytest.raises(RuntimeError, match="lost ack"):
        enrich_once(settings, state=state, appview=appview, client=client)
    first = client.insert_interaction_rows.call_args
    assert state.counts()["outbox_chunks"] == 2
    changed = post_metadata(uri("p"), "did:plc:author", {"text": "Changed", "createdAt": "2021-01-01T00:00:00Z"}, [])
    assert state.remember([changed])[uri("p")]["text_raw"] == "Target"
    client.insert_interaction_rows.side_effect = None
    report = enrich_once(settings, state=EnrichmentState(settings), appview=appview, client=client)
    assert client.insert_interaction_rows.call_args_list[1] == first
    assert report["submitted_interactions"] == 2
    assert report["pending_interactions"] == 0
    appview.get_posts.assert_not_called()


def test_rate_limit_keeps_pending_but_cached_targets_continue(tmp_path):
    settings = settings_for(tmp_path)
    state = EnrichmentState(settings)
    state.stage("run:0", [activity(0, uri("missing")), activity(1, uri("cached"))], {})
    state.remember([post_metadata(uri("cached"), "did:plc:author", post(uri("cached"))["record"], [])])
    appview = Mock()
    appview.get_posts.return_value = ([], 9999999999)
    report = enrich_once(settings, state=state, appview=appview, client=Mock(), topics=topics())
    assert report["submitted_interactions"] == 1
    assert report["pending_interactions"] == 1
    enrich_once(settings, state=state, appview=appview, client=Mock(), topics=topics())
    assert appview.get_posts.call_count == 1


def test_pending_uri_rotation_and_state_binding(tmp_path):
    settings = settings_for(tmp_path, enrichment_max_uris=1)
    state = EnrichmentState(settings)
    state.stage("run:0", [activity(0, uri("p")), activity(1, uri("q"))], {})
    assert state.waiting_uris(1) == [uri("p")]
    assert state.waiting_uris(1) == [uri("q")]
    with pytest.raises(RuntimeError, match="different source"):
        EnrichmentState(settings_for(tmp_path, kafka_topic="other"))
    with worker_lock(state):
        with pytest.raises(RuntimeError, match="Another enrichment worker"):
            with worker_lock(state):
                pass


def test_more_uris_than_round_budget_remain_for_next_round(tmp_path):
    settings = settings_for(tmp_path, enrichment_max_uris=2)
    state = EnrichmentState(settings)
    state.stage("run:0", [activity(i, uri(str(i))) for i in range(5)], {})
    appview = Mock()
    appview.get_posts.side_effect = lambda uris: ([post(u) for u in uris], 0)
    client = Mock()
    assert enrich_once(settings, state=state, appview=appview, client=client, topics=topics())["pending_interactions"] == 3
    assert enrich_once(settings, state=state, appview=appview, client=client, topics=topics())["pending_interactions"] == 1
    assert enrich_once(settings, state=state, appview=appview, client=client, topics=topics())["pending_interactions"] == 0
    assert [len(call.args[0]) for call in appview.get_posts.call_args_list] == [2, 2, 1]


def test_worker_flushes_at_25_distinct_uris_or_maximum_wait(tmp_path, monkeypatch):
    settings = settings_for(tmp_path)
    state = EnrichmentState(settings)
    clock = 1000.0
    monkeypatch.setattr("bluesky_processing.enrichment_state.time.time", lambda: clock)
    state.stage("run:0", [activity(i, uri("same")) for i in range(30)], {})
    assert not state.work_due(60)  # Thirty activities still need only one URI.
    clock = 1059.0
    assert not state.work_due(60)
    clock = 1060.0
    assert state.work_due(60)
    state.waiting_uris(250, force=False)
    assert not state.work_due(60)  # Missing URI is retried after a delay, without busy looping.
    state.stage("run:1", [activity(i + 100, uri(str(i))) for i in range(24)], {})
    assert not state.work_due(60)
    state.stage("run:2", [activity(200, uri("25th"))], {})
    assert state.work_due(60)


def test_row_budget_keeps_remaining_cached_activities_for_next_round(tmp_path):
    settings = settings_for(tmp_path, enrichment_max_rows=1)
    state = EnrichmentState(settings)
    state.stage("run:0", [activity(0, uri("p")), activity(1, uri("p"))], {})
    state.remember([post_metadata(uri("p"), "did:plc:author", post(uri("p"))["record"], [])])
    assert enrich_once(settings, state=state, client=Mock())["pending_interactions"] == 1
    assert state.work_due(60)
    assert enrich_once(settings, state=state, client=Mock())["pending_interactions"] == 0
