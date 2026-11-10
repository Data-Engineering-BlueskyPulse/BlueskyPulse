"""Canonical metadata in a server-managed, bounded Hazelcast map."""

import json


class MetadataCache:
    def __init__(self, settings, *, client=None):
        if client is None:
            import hazelcast

            client = hazelcast.HazelcastClient(
                cluster_name=settings.hazelcast_cluster_name,
                cluster_members=settings.hazelcast_members,
                cluster_connect_timeout=settings.hazelcast_timeout_seconds,
                invocation_timeout=settings.hazelcast_timeout_seconds,
            )
        self.client = client
        self.map = client.get_map(settings.hazelcast_map_name).blocking()

    def lookup(self, uris) -> dict:
        keys = set(uris)
        return {uri: json.loads(payload) for uri, payload in self.map.get_all(keys).items()} if keys else {}

    def remember(self, values) -> dict:
        result = {}
        for value in values:
            uri = value["record_uri"]
            existing = self.map.put_if_absent(uri, json.dumps(value, ensure_ascii=False))
            result[uri] = json.loads(existing) if existing is not None else value
        return result

    def close(self):
        self.client.shutdown()
