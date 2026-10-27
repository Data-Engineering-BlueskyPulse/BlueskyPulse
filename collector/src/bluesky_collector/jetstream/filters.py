"""
Exact filter matching for segment rows, mirroring the Go client's filter.go.

The planSnapshot planner over-approximates (uses bloom filters + block summaries),
so the client MUST apply exact filters to each decoded row.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Collection, Iterable

from bluesky_collector.jetstream.jss import (
    KIND_ACCOUNT,
    KIND_IDENTITY,
    KIND_SYNC,
)

VALID_OPERATIONS = frozenset({"create", "update", "delete"})


@dataclass
class EventFilter:
    """
    Server-side Jetstream filter parameters, translated to an exact client matcher.

    collections : exact NSIDs or "app.bsky.feed.*"-style namespace wildcards.
                  A collection filter constrains ONLY commit events.
                  identity/account/sync events pass regardless (unless kinds excludes them).
    dids        : exact DID strings; empty = all.
    kinds       : "commit", "identity", "account", "sync"; empty = all.
    operations  : "create", "update", "delete"; empty = all. Like collections,
                  this constrains ONLY commit events. Jetstream has no
                  server-side operation filter, so this is client-side only.
    after_seq   : exclusive lower bound (row with seq == after_seq is skipped).
    before_seq  : inclusive upper bound (row with seq > before_seq is skipped).
                  0 or None = no upper bound.
    """

    collections: list[str] = field(default_factory=list)
    dids: list[str] = field(default_factory=list)
    kinds: list[str] = field(default_factory=list)
    operations: list[str] = field(default_factory=list)
    after_seq: int = 0
    before_seq: int = 0  # 0 = no upper bound

    # Derived sets built once in __post_init__
    _coll_set: frozenset[str] = field(init=False, repr=False, compare=False)
    _did_set: frozenset[str] = field(init=False, repr=False, compare=False)
    _kind_set: frozenset[str] = field(init=False, repr=False, compare=False)
    _op_set: frozenset[str] = field(init=False, repr=False, compare=False)
    _coll_wildcards: list[str] = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        exact: list[str] = []
        wildcards: list[str] = []
        for c in self.collections:
            if c.endswith(".*"):
                wildcards.append(c[:-1])  # store prefix, e.g. "app.bsky.feed."
            else:
                exact.append(c)
        object.__setattr__(self, "_coll_set", frozenset(exact))
        object.__setattr__(self, "_coll_wildcards", wildcards)
        object.__setattr__(self, "_did_set", frozenset(self.dids))
        object.__setattr__(self, "_kind_set", frozenset(self.kinds))
        object.__setattr__(self, "_op_set", frozenset(self.operations))

    # ── public API ────────────────────────────────────────────────────────────

    def matches(self, row: dict) -> bool:
        """Return True iff the row passes all filters."""
        seq: int = row["seq"]

        # Seq window
        if self.after_seq and seq <= self.after_seq:
            return False
        if self.before_seq and seq > self.before_seq:
            return False

        # DID filter (applies to all kinds)
        if self._did_set and row.get("did") not in self._did_set:
            return False

        kind_int: int = row["kind_int"]

        # Kinds filter
        if self._kind_set:
            # Map kind_int to the wire kind name used in the filter.
            wire_kind = _kind_int_to_wire(kind_int)
            if wire_kind not in self._kind_set:
                return False

        # Collection filter — only applies to commit events.
        if self.collections and _is_commit_kind(kind_int):
            coll = row.get("collection", "")
            if not self._collection_matches(coll):
                return False

        # Operation filter — only applies to commit events. Create-resync rows
        # already carry kind "create", matching how the wire renders them.
        if self._op_set and _is_commit_kind(kind_int):
            if row["kind"] not in self._op_set:
                return False

        return True

    def filter(self, rows: Iterable[dict]) -> Iterable[dict]:
        return (r for r in rows if self.matches(r))

    # ── helpers ───────────────────────────────────────────────────────────────

    def _collection_matches(self, coll: str) -> bool:
        if coll in self._coll_set:
            return True
        for prefix in self._coll_wildcards:
            if coll.startswith(prefix):
                return True
        return False


def _is_commit_kind(kind_int: int) -> bool:
    return kind_int not in (KIND_IDENTITY, KIND_ACCOUNT, KIND_SYNC)


def _kind_int_to_wire(kind_int: int) -> str:
    """Map segment kind integer to the wire name used in the 'kinds' filter."""
    if _is_commit_kind(kind_int):
        return "commit"
    if kind_int == KIND_IDENTITY:
        return "identity"
    if kind_int == KIND_ACCOUNT:
        return "account"
    if kind_int == KIND_SYNC:
        return "sync"
    return "unknown"


def message_matches_operations(message: dict, operations: Collection[str]) -> bool:
    """
    Apply the operation filter to a live v2 message (subscribeEvents frame).

    Non-commit events (identity/account/sync) always pass, consistent with
    EventFilter.matches. An empty `operations` means all operations pass.
    """
    if not operations:
        return True
    payload = message.get("payload") or {}
    if not str(payload.get("$type", "")).endswith("#commit"):
        return True
    return payload.get("operation") in operations


def filter_from_params(params: dict) -> EventFilter:
    """Build an EventFilter from a job params dict."""
    return EventFilter(
        collections=params.get("collections") or [],
        dids=params.get("dids") or [],
        kinds=params.get("kinds") or [],
        operations=params.get("operations") or [],
        after_seq=params.get("after_seq") or 0,
        before_seq=params.get("before_seq") or 0,
    )
