"""Memory groups: cache hits, three flush thresholds, failures and independent timer."""

import threading
from unittest.mock import Mock

import pytest

from bluesky_processing.config import Settings
from bluesky_processing.enrichment import EnrichmentBuffer
from bluesky_processing.interactions import post_metadata
from bluesky_processing.topics import TopicRule, compile_topics


def uri(i):
    return f"at://did:plc:author/app.bsky.feed.post/{i}"


def activity(i, target=None):
    return dict(source_record_uri=f"at://did:plc:actor/app.bsky.feed.like/{i}", operation="create",
                interaction_type="like", actor_did="did:plc:actor", subject_uri=target or uri(i),
                event_time="2026-11-02T03:00:00.123456+00:00",
                ingest_time="2026-11-10T03:01:00.654321+00:00")


def post(target):
    return dict(uri=target, author={"did": "did:plc:author"}, record=dict(
        text="Target", createdAt="2020-01-01T00:00:00Z", tags=["spark", "untracked"]))


def make_buffer(memory_cache, publisher, **settings):
    appview = Mock()
    appview.get_posts.side_effect = lambda uris: [post(u) for u in uris]
    return EnrichmentBuffer(Settings(_env_file=None, **settings), memory_cache, publisher,
                            appview=appview, clock=Mock(return_value=1000.0))


def test_hits_publish_without_buffer_and_keep_full_cache(memory_cache, publisher):
    rules = compile_topics((TopicRule("tech", "Tech", (), ("untracked",)),))
    metadata = post_metadata(uri(0), "did:plc:author", post(uri(0))["record"], rules)
    memory_cache.remember([metadata])
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(0)], frozenset({"spark"}), rules)
    assert len(publisher.rows) == 1
    assert publisher.rows[0]["subject_hashtags"] == ["spark"]
    assert publisher.rows[0]["subject_topic_ids"] == ["tech"]
    assert publisher.rows[0]["ingest_time"] == activity(0)["ingest_time"]
    assert memory_cache.lookup([uri(0)])[uri(0)]["hashtags"] == ["spark", "untracked"]
    assert not buffer.pending_by_uri and buffer.started_at is None
    buffer.appview.get_posts.assert_not_called()


def test_25_distinct_uris_flush_and_reset_before_next_arrival(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(i) for i in range(26)], frozenset({"spark"}), [])
    assert len(buffer.appview.get_posts.call_args.args[0]) == 25
    assert len(publisher.rows) == 25
    assert list(buffer.pending_by_uri) == [uri(25)] and buffer.pending_count == 1
    assert buffer.started_at == 1000.0
    buffer.flush()
    assert len(publisher.rows) == 26 and buffer.started_at is None
    assert all(row["ingest_time"] == activity(0)["ingest_time"] for row in publisher.rows)


def test_1000_interactions_one_uri_flush(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(i, uri(0)) for i in range(999)], frozenset(), [])
    buffer.appview.get_posts.assert_not_called()
    buffer.add([activity(999, uri(0))], frozenset(), [])
    buffer.appview.get_posts.assert_called_once_with([uri(0)])
    assert len(publisher.rows) == 1000
    assert not buffer.pending_by_uri and buffer.started_at is None


def test_deadline_keeps_batch_configuration_and_resets(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(0)], frozenset({"spark"}), [])
    buffer.clock.return_value = 1059
    buffer.add([activity(1, uri(0))], frozenset(), [])
    assert buffer.started_at == 1000
    buffer.flush_due()
    assert not publisher.rows
    buffer.clock.return_value = 1060
    buffer.flush_due()
    assert [row["subject_hashtags"] for row in publisher.rows] == [["spark"], []]
    assert buffer.started_at is None and not buffer.pending_by_uri


def test_timer_flushes_without_new_kafka_batches(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(0)], frozenset(), [])
    delivered = threading.Event()
    original = publisher.publish
    publisher.publish = lambda row: (original(row), delivered.set())[0]
    buffer.clock.return_value = 1060
    buffer.start()
    try:
        assert delivered.wait(5)
    finally:
        buffer.close()
    assert not buffer.thread.is_alive() and buffer.started_at is None


@pytest.mark.parametrize("failure", ["missing", "exception", "publish"])
def test_failure_drops_group_without_retry(memory_cache, publisher, failure):
    buffer = make_buffer(memory_cache, publisher)
    if failure == "missing":
        buffer.appview.get_posts.side_effect = lambda uris: []
    elif failure == "exception":
        buffer.appview.get_posts.side_effect = RuntimeError("upstream down")
    else:
        publisher.publish = Mock(side_effect=RuntimeError("Kafka down"))
    buffer.add([activity(0)], frozenset(), [])
    buffer.flush()
    buffer.flush()
    assert buffer.appview.get_posts.call_count == 1
    assert not buffer.pending_by_uri and buffer.pending_count == 0 and buffer.started_at is None


def test_post_validation_ignores_unrequested_and_invalid_metadata(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.appview.get_posts.side_effect = lambda uris: [post(uri(0)), post(uri(999)),
        {"uri": uri(1), "author": [], "record": {}}, {"uri": uri(2), "author": {"did": "bad"}}]
    buffer.add([activity(i) for i in range(3)], frozenset(), [])
    buffer.flush()
    assert len(publisher.rows) == 1 and publisher.rows[0]["subject_uri"] == uri(0)


def test_pending_uses_post_arriving_in_cache_before_flush(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(0)], frozenset({"spark"}), [])
    memory_cache.remember([post_metadata(uri(0), "did:plc:author", post(uri(0))["record"], [])])
    buffer.flush()
    buffer.appview.get_posts.assert_not_called()
    assert len(publisher.rows) == 1 and not buffer.pending_by_uri


def test_arrival_waits_for_flush_and_reset(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher, enrichment_max_rows=1)
    entered, release = threading.Event(), threading.Event()
    def blocked(uris):
        entered.set()
        assert release.wait(5)
        return []
    buffer.appview.get_posts.side_effect = blocked
    first = threading.Thread(target=lambda: buffer.add([activity(0)], frozenset(), []))
    first.start()
    assert entered.wait(5)
    second = threading.Thread(target=lambda: buffer.add([activity(1)], frozenset(), []))
    second.start()
    assert second.is_alive()
    release.set()
    first.join(5)
    second.join(5)
    assert not first.is_alive() and not second.is_alive()
    assert buffer.appview.get_posts.call_args_list[0].args[0] == [uri(0)]
    assert buffer.appview.get_posts.call_args_list[1].args[0] == [uri(1)]
    assert not buffer.pending_by_uri and buffer.started_at is None


def test_arrival_at_deadline_uses_metadata_hydrated_by_flush(memory_cache, publisher):
    buffer = make_buffer(memory_cache, publisher)
    buffer.add([activity(0)], frozenset(), [])
    buffer.clock.return_value = 1060
    buffer.add([activity(1, uri(0))], frozenset(), [])
    assert len(publisher.rows) == 2
    assert not buffer.pending_by_uri and buffer.started_at is None
    buffer.appview.get_posts.assert_called_once_with([uri(0)])
