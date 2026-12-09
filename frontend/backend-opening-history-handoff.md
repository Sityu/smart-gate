# Backend handoff: partial openings missing from history

## Request and scope

The owner cannot see their on-foot commands in opening history. History should
include both opening types, labeled **Full open** and **Partial open** in the UI.
Backend work belongs in the backend chat; no backend code was changed here.

## Confirmed cause

`src/durable-objects/CommandJournal.ts` filters both `openings()` and
`lastTrigger()` to `intent='full_open'`. Acknowledged `pedestrian` commands are
therefore excluded regardless of their actor. `src/api/index.ts` also drops the
intent when mapping opening rows to the public response.

## Required backend changes

- Include `full_open` and `pedestrian` in both queries, keeping the acknowledged
  state and non-null acknowledgement timestamp filters. Exclude STOP and all
  unsuccessful or unresolved outcomes.
- Preserve ordering by `acknowledged_at DESC, rowid DESC`. Apply the ten-row limit
  after filtering the combined opening types, not separately per type or user.
- Select and return `intent` from `openings()` and forward it through the API
  mapping and `CommandGateway` response type in `src/commands.ts`.
- Keep `lastTriggeredAt` and `lastTriggeredBy` in status aligned with the latest
  acknowledged opening of either type. No new status field is needed by the UI.
- Preserve existing `details` permission checks and redaction, actor name/email
  resolution, device isolation, aliases, and read-only access while offline.

Expected additive response for `GET /api/v1/gates/main/openings`:

```json
{
  "openings": [
    {
      "id": "command-id",
      "at": "2026-12-09T09:00:00.000Z",
      "intent": "pedestrian",
      "by": { "name": "Alex", "email": "alex@example.com" }
    }
  ]
}
```

Use the existing wire values `pedestrian` and `full_open`; the frontend maps them
to **Partial open** and **Full open**. Do not invent a physical gate outcome from
an acknowledgement. Historical full-opening pulses used for closing cannot be
reclassified without additional stored evidence.

Existing retained pedestrian rows should become visible through the corrected
query; no synthetic history or new gate commands are needed. Do not promise
recovery of rows already removed by the journal's retention policy.

## Frontend deployed — 2026-12-09

- `OpeningEntry` and `readOpenings()` accept optional `intent` for a compatible
  rollout and validate supplied values.
- History rows show a compact opening-type label. Older responses without the
  field remain readable and show no guessed type.
- The header immediately reflects the newest acknowledged local full or partial
  opening; STOP/closing does not replace it.
- The local demo includes both types.

The missing server history remains unresolved until the backend query changes
are implemented and deployed. Frontend version `4b39182f-6460-4eaa-81ca-c69b4f7d306d` is deployed at
<https://smart-gate.access-hub.workers.dev>. Relevant frontend tests (58) and the
production build passed; the live homepage and health smoke check are recorded
in the frontend chat. Preserve these assets when deploying the backend fix.

## Backend acceptance checks

Cover mixed full/partial acknowledgements from multiple users, failed/pending/
unknown commands and STOP, more than ten qualifying rows, tied timestamps,
name/email fallbacks, and both mock/Shelly device selection. Verify latest status
metadata after partial acknowledgement and that STOP leaves it unchanged.
Keep the existing details-permission tests, including no-details status redaction
and forbidden history access. Update tests that currently expect pedestrian
commands to be excluded.

No physical gate actuation is needed to validate these history queries.
