# Known issues

Only issues that remain true after this release are listed. Fixed defects and their evidence live in
[`REPOSITORY_AUDIT.md`](REPOSITORY_AUDIT.md).

## Functional

| ID | Issue | Impact | Confidence | Next step |
| --- | --- | --- | --- | --- |
| OBJ-01 | Coffee/tea/cook/water/window/music still produce a pose and a toast, not persistent object state | The world can imply a result it did not create | Confirmed | Object state machines (plan §1) |
| OBJ-02 | A door leaf is visual; traversal is not blocked while it is mid-swing | A body can conceptually cross during the 250 ms opening | Confirmed | Gate door edges on `opening/open` state |
| OBJ-03 | Trace age/strength does not drive opacity | Old traces can look as warm as recent ones | Confirmed | Age curve in `traces.ts` |
| PRES-02 | A reconnect re-animates the last intended destination from the last reached node | A finished walk can replay once | Suspected | Persist arrival state or include route metadata |
| ACT-02 | Expired activity disappears on the 15 s client tick and on the next server view, but no realtime expiry event is pushed | A partner may see an activity up to 15 s past expiry | Confirmed | Publish an expiry event or schedule a client timer per activity |
| MSG-02 | Delivery/read semantics are timestamp-based, not per-message state | “Read” means the partner marked a timestamp, not a specific message | Confirmed | Per-message delivery receipts if the product needs them |
| NOTE-01 | Placing a note is modelled as a gift; there is no separate durable “surface note” object | The three messaging surfaces are not fully distinct | Confirmed | Gate 5 product depth |

## Engineering

| ID | Issue | Impact |
| --- | --- | --- |
| VER-01 | No physical Android/iOS run in this session | Microphone, background, thermals and hardware Back are not verified |
| VER-02 | HUD was changed after the last screenshots | The new composition is not visually reviewed at any width |
| VER-03 | `tests/integration/account-lifecycle.test.ts` exercises `server/`, the retired backend | It does not prove Worker behavior in CI |
| VER-04 | The backend stream's local Wrangler checks were not reproduced by the parent stream | D1 atomicity is code-reviewed and locally exercised once, not continuously tested |
| VER-05 | Frame-time, draw calls, texture memory and long-session heap are not measured | No performance claim is made |
| VER-06 | CSP is delivered but not audited in a browser console | A policy violation could appear only at runtime |
| VER-07 | No native Arabic/German copy review | Tone may read translated rather than authored |
| VER-08 | `docs/ASSETS.md` still lists “Soft sounds” as a setting with no audio | The preference must be implemented or removed |

## Product boundaries (unchanged)

- No calls, live audio, video or passive microphone.
- No push notifications, no email delivery, no password-reset email.
- No end-to-end encryption; the host can read stored content.
- No public surface, discovery or third-party analytics.
- Account recovery remains an operator task.
- Single-region Cloudflare dependency; D1 and R2 backups must be paired.
