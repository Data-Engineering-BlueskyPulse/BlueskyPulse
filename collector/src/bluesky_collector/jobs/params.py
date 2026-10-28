"""
Validation for job params stored in job.params.

Used by the CLI today and intended for the future UI/backend, so the rules
live in one place.
"""
from __future__ import annotations

from bluesky_collector.jetstream.filters import VALID_OPERATIONS

VALID_KINDS = frozenset({"commit", "identity", "account", "sync"})

# Limits enforced by Jetstream before the WebSocket upgrade / plan request.
MAX_COLLECTIONS = 100
MAX_DIDS = 10_000


def validate_params(params: dict) -> None:
    """Raise ValueError if the job params cannot produce a valid job."""
    kinds = params.get("kinds") or []
    operations = params.get("operations") or []
    collections = params.get("collections") or []
    dids = params.get("dids") or []

    bad_kinds = sorted(set(kinds) - VALID_KINDS)
    if bad_kinds:
        raise ValueError(
            f"Unknown kinds {bad_kinds}; expected any of {sorted(VALID_KINDS)}"
        )

    bad_ops = sorted(set(operations) - VALID_OPERATIONS)
    if bad_ops:
        raise ValueError(
            f"Unknown operations {bad_ops}; expected any of {sorted(VALID_OPERATIONS)}"
        )

    # Empty kinds means all kinds, so commit is included.
    commit_included = not kinds or "commit" in kinds
    if operations and not commit_included:
        raise ValueError(
            "operations only applies to commit events; add 'commit' to kinds"
        )
    if collections and not commit_included:
        raise ValueError(
            "collections only applies to commit events; add 'commit' to kinds"
        )

    if len(collections) > MAX_COLLECTIONS:
        raise ValueError(f"At most {MAX_COLLECTIONS} collections are allowed")
    if len(dids) > MAX_DIDS:
        raise ValueError(f"At most {MAX_DIDS} DIDs are allowed")

    after_seq = params.get("after_seq")
    before_seq = params.get("before_seq")
    if after_seq is not None and before_seq is not None and after_seq >= before_seq:
        raise ValueError("after_seq must be lower than before_seq")
