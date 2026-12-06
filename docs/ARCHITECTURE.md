# Architecture

## One origin, three platform services

BAYN is served by a single Cloudflare Worker that owns both the REST API and the built SPA. D1 is
the source of durable truth; R2 stores private voice objects; the platform-managed Realtime hub
carries ephemeral presence and broadcasts. The browser never talks to D1, R2 or the hub directly.

```
Browser
  ├─ HTML/JS/CSS  ────────────────  Worker + static ASSETS
  ├─ fetch /api/*  ───────────────  Web Fetch router ── D1
  ├─ WebSocket ticket ────────────  Realtime hub (server-issued ticket)
  └─ <audio> /api/voice/:id  ─────  Worker ── R2 (authenticated, Range)
```

`worker/index.ts` bootstraps the schema on API requests, performs cheap hourly maintenance, and
falls back to `index.html` for client routes. Static assets receive long-lived immutable caching;
API responses are `no-store`.

## State layers

| Layer | Owner | Examples |
| --- | --- | --- |
| Durable shared state | D1 | users, sessions, homes, members, invitations, messages, gifts, memories, wishes, rituals, decor, outfits, moods, activities |
| Durable audio | R2 | voice objects, addressed by an unguessable key and authorized by membership |
| Ephemeral presence | Realtime hub | connected members, last activity, typing |
| Scene presentation | Client | camera, walking animation, lighting, speech bubbles |

Every mutation commits to D1 first. The Worker then publishes the committed event through Realtime.
A dropped socket is repaired by re-fetching `/api/me` and collection endpoints on the next `ready`;
reconnect never loses a committed message or duplicates a gift.

Messages carry a client-generated `clientId`, enforced by `UNIQUE(home_id, client_id)` and deduped
in the UI. Voice upload writes the R2 object before the D1 transaction; if the transaction fails the
object is deleted, and maintenance also removes unreferenced objects.

## Database and the two-person invariant

The idempotent D1 schema includes users, sessions, homes, members, invitations, characters, outfits,
member state/presence/activity/moods, messages/reactions, voice metadata, read states, gifts,
memories, wishlist items, rituals, room objects, room events, auth attempts and maintenance.

The two-seat rule has three layers:

1. `idx_home_members_single_home` is unique, so one account belongs to at most one home.
2. `home_members_max_two` is a `BEFORE INSERT` D1 trigger that aborts a third row even under a race.
3. The accept handler inserts only when the seat count is below two and the invitation is still
   live; a trigger error is mapped to `409 home_full`.

Invitation tokens are stored as SHA-256 hashes, are single-use, and expire. A used link returns
`410`, a full home `409`, and a non-member `403 no_home`.

## Auth and sessions

Passwords use PBKDF2-SHA-256 with a random salt and 100,000 iterations — Cloudflare Workers rejects
higher PBKDF2 counts. Session tokens are random 32-byte values; only their SHA-256 hash is stored in
D1. The `HttpOnly`, `SameSite=Lax`, `Secure`-on-HTTPS cookie expires after 30 days. Auth attempts are
throttled in a D1-backed fixed window so the limit survives isolates and cold starts.

## Realtime

`POST /api/realtime/ticket` requires a session and home membership. The server derives the room and
user id, asks the managed hub for a short-lived single-use ticket, and returns only
`{ ticket, expiresAt, websocketUrl }`. The browser never chooses a room, user id, or publish right.
The Worker publishes trusted events after D1 commits; client frames are presence-only. Sockets renew
with a fresh ticket before expiry, and a reconnect reloads the authoritative snapshot.

The room is `home:<homeId>`. There is no discovery endpoint and no public channel.

## Maintenance

`worker/maintenance.ts` deletes expired sessions, room events older than 90 days, stale invitations,
member-scoped rows with no seat, old auth attempts and unreferenced R2 objects. Because the managed
deploy manifest has no cron trigger, the Worker checks at most once per hour on API traffic; a
`scheduled` handler is also exported for a future trigger.

## The room

`shared/world.ts` is the single geometry source for room extents, camera framing, navigation nodes,
doors, hitboxes and interactions. The renderer and server validation share it. Characters follow A*
paths; only destinations are shared, never position streams. Quality adapts to device pixel ratio,
redraw rate and reduced-motion preference; the 3D loop pauses when the tab is hidden.

Character art is original, code-drawn Canvas2D composed into a depth-tested billboard. No third-party
character sprites or textures are used.

## Atmosphere and the other person

`src/scene/ambience.ts` derives the light from the visitor's own clock: sunrise and sunset for the
day of the year, interpolated across seven phases (dawn, morning, midday, afternoon, dusk, night,
deep night). `world.ts` applies the palette to the sun, the long shadow, the sky cards and the lamp
glow, and re-samples every minute or when the tab becomes visible. This is a designed model, not a
physical sky simulation.

`src/scene/traces.ts` builds the small evidence of the partner from durable state alone — warmth on
a seat, an open book, a pair of slippers — and hides it entirely while the member is `hidden`.
Arrival is a one-per-session veil guarded by `sessionStorage`, never a per-update animation.
`src/experience.css` layers these treatments over the base styles and respects reduced motion.

## Voice

The client records only from an explicit microphone gesture, uploads a Blob with duration and peaks,
and releases the microphone on stop or discard. The Worker validates MIME type, size and duration,
writes to R2, then commits metadata. Playback is authenticated and supports Range so seeking does
not download the whole object.
