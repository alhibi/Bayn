# ADR 0002 — D1 as an atomic ledger for shared state

**Date:** 2026-12-06
**Status:** Accepted

## Context

Several paths read a value and then wrote it in a separate statement: rate-limit counters, ritual
`entries_json`, and voice storage quota. Concurrent requests could pass the same check or overwrite
each other. Request bodies were buffered before rejection, and suffix byte ranges were parsed as
`0..N`.

## Decision

- **Rate limits** use one conditional upsert/increment returning the new count. No read-then-write.
- **Ritual answers** live in `ritual_entries (ritual_id, user_id)` with an atomic UPSERT. The legacy
  JSON column is migrated once and never written again.
- **Voice quota** uses `voice_usage (home_id, used_bytes, reserved_bytes)`. Capacity is reserved with
  a conditional update before the body is consumed, reconciled to actual bytes, committed with the
  message in one D1 batch, and released on every failure path.
- **Activities** store `expires_at` computed from server time; views suppress expired rows.
- **Bodies** are consumed as streams with a byte counter that cancels at the cap. Content-Length is
  only an early hint.
- **Ranges** are parsed by a pure function covering normal, open-ended and suffix forms; malformed or
  unsatisfiable requests return `416` with `Content-Range: bytes */size`.
- **Messages** are hydrated with a bounded set of `IN (...)` queries and paginated by an opaque
  `(created_at, id)` cursor.

## Consequences

- Migration is additive and idempotent; existing homes get a ledger seeded from their recordings.
- The API remains the authorization boundary. D1 has no RLS; every query is scoped by the session's
  membership.
- Cross-isolate races are handled by single-statement atomicity, but continuous concurrent testing is
  still a release task (`KNOWN_ISSUES.md` VER-04).
