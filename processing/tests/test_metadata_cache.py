"""Hazelcast values are full JSON metadata, stable until server-side eviction."""

import json
from unittest.mock import Mock
from bluesky_processing.config import Settings
from bluesky_processing.metadata_cache import MetadataCache


def test_cache_json_lookup_and_first_write_until_eviction():
    values = {}
    proxy = Mock()
    proxy.put_if_absent.side_effect = lambda key, value: values.get(key) if key in values else (values.update({key: value}) or None)
    proxy.get_all.side_effect = lambda keys: {key: values[key] for key in keys if key in values}
    client = Mock()
    client.get_map.return_value.blocking.return_value = proxy
    cache = MetadataCache(Settings(_env_file=None), client=client)
    original = {"record_uri": "uri", "hashtags": ["spark", "all"], "topic_ids": ["old"]}
    assert cache.remember([original]) == {"uri": original}
    assert json.loads(values["uri"]) == original
    changed = {**original, "topic_ids": ["new"]}
    assert cache.remember([changed]) == {"uri": original}
    assert cache.lookup(["uri", "missing"]) == {"uri": original}
    values.clear()
    assert cache.remember([changed]) == {"uri": changed}
    cache.close()
    client.shutdown.assert_called_once()
