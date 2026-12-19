# Vote ink

## What

TownHall still uses Prisma/MySQL for users, forums, petitions **as discussion**, meetings, RSVP, projects, notifications, and password reset.

**Vote facts** (citizen opinions on a measure, and town-council roll-call) live in an append-only file, not in `model Vote`. Prisma `Vote` (`unique(petitionId, userId)` + `updatedAt`) is a **denormalized cache**. If a MySQL admin edits or deletes those rows, the published tally is rebuilt from ink and ink wins.

Two kinds, named in code:

| Kind | Code | What it is | What it is not |
| --- | --- | --- | --- |
| Council roll-call | `CouncilRollCall` | Identified, public votes of a small council (~10). Digital is an accepted compromise because the votes are already public. | A secret civic election |
| Citizen opinion | `CitizenOpinion` | Signed opinions on a petition/measure | An election result |

Secret civic / general elections stay paper (out of scope here). TownHall must not become a DRE.

## Why

Brian’s threat is a rogue MySQL admin flipping elections stored next to the CMS. Recasting used to `UPDATE` the same `Vote` row. This branch treats recast as a **new fact that supersedes**. Soft-delete/supersede only. Deleting a MySQL row cannot change the published tally.

Forums, petitions, and meetings are **not** rewritten onto a ledger.

## How

- Store: JSONL at `data/vote-ink/facts.jsonl` (or `VOTE_INK_PATH`). Each line is one fact. Each fact includes `prevHash` and `hash` (SHA-256 of a canonical body). Editing or dropping a line breaks the chain; `facts()` refuses to publish a tally from a broken chain.
- Recast window: still ~60 minutes from the **first** ink fact (`lib/voting.ts`). Recast appends; it does not restart the window.
- Citizen opinions: `POST /api/petitions/:id/vote` (JSON). Tally fields are opinions, labeled `voteKind: "CitizenOpinion"`.
- Council roll-call: `GET`/`POST /api/meetings/:id/roll-call` (JSON, `motionId` optional). Response includes `roll: [{ voterId, choice }]` because voter identity is on the fact (`voterPublic: true`).
- Cache: after an opinion is appended, `rebuildPetitionVoteCache` rewrites Prisma `Vote` for that petition. Charts that still read MySQL may drift until rebuild; petition JSON overlays ink.

### Tests

```bash
npm run test:vote-ink
```

### Out of scope

- Paper ballots, scanners, Fabric, XML APIs, clerk password invention.
- Migrating historical MySQL `Vote` rows into ink (legacy cache is used only when a measure has **no** ink facts yet).
