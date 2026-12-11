# Caravan

Group trip planning in one place: a shared itinerary everyone edits live, and polls to settle dates, places and stays. Built for the one person in every friend group who organises; everyone else joins with a link and no sign-up.

V1 scope: one trip, one shared itinerary, invite by link, voting. Cost splitting comes later. Caravan never books anything; it links out.

## Architecture

```
 Browser ──HTTP──▶ Next.js (server actions) ──Prisma──▶ Postgres
    │                                                     ▲
    └──WebSocket──▶ Sync server (Hocuspocus + Yjs) ───────┘
```

Two kinds of state, two sync strategies:

| State | Where it lives | How conflicts resolve |
| --- | --- | --- |
| Trips, members, invites, polls, votes | Postgres rows, written only by Next.js server actions | Server-authoritative. Constraints make races safe (see below). |
| Itinerary | A Yjs CRDT document per trip, relayed and persisted by the sync server | Merged on every client. Works offline. |

The sync server is one small, always-on Node process. Next.js never holds sockets, so it can run on serverless hosting. The two share only Postgres and `SYNC_TOKEN_SECRET`.

### Identity and auth

No accounts in V1. Each browser gets a random key in an httpOnly cookie, and a `Member` row stores its SHA-256 hash. Opening an invite link twice in the same browser returns the existing membership. The organiser can reset the invite link, which makes the old one stop working.

The sync server is on another origin and can't read that cookie, so the browser asks Next.js for a 10-minute HMAC-signed token (`/api/trips/:id/sync-token`) on every (re)connect. The sync server checks the signature, that the token's trip matches the document, and that the member still exists.

### Itinerary conflict behaviour

Modelled in `src/lib/itinerary/model.ts`, with each case below covered by `model.test.ts`:

| Concurrent situation | Result |
| --- | --- |
| Two people edit different fields of one item | Both edits kept |
| Two people type in the same title or notes | Merged character by character (Y.Text) |
| Two people set the same time, place or link | One value wins, the same on every device |
| Two people move the same item | It ends up in one place, never duplicated |
| Two people insert at the same position | Both items kept, same order everywhere |
| One deletes a day while another adds to it | The new item is kept under "Unscheduled" |
| One deletes an item while another edits it | Delete wins |

Items live in one flat `Y.Map` keyed by id, with `dayId` and a fractional-index `order` key. That's what makes moves safe: in a `Y.Array`, a move is delete plus insert, and two concurrent moves duplicate the item.

Offline: the document is also saved to IndexedDB in the browser, so it opens instantly and keeps accepting edits with no connection. On reconnect, Yjs exchanges state vectors and sends only the missing updates. `sync-server/server.test.ts` covers this end to end over real WebSockets, along with presence, auth rejection and persistence across a server restart.

Presence (who's online, who is editing which item) uses Yjs awareness, which is never persisted. Undo only reverts your own changes.

### Votes under concurrency

A `Vote` row has a `choiceKey`, unique per `(poll, member, choiceKey)`. For single-choice polls it is the constant `"single"`, so a member can hold only one vote per poll and changing your vote is one atomic upsert. For multi-choice polls it is the option id. Clients send "selected / not selected", never "toggle", so retries and double clicks are harmless. `polls.test.ts` fires 12 parallel votes from one member and checks that exactly one row survives.

After a write, the client sends a data-free `server-data-changed` message over the trip's socket, and the sync server relays it so the other members refetch. That's how a vote or a new member shows up for everyone without a reload.

## Running locally

Needs Node 22 and Postgres 16 (`docker compose up -d` starts one).

```bash
cp .env.example .env
npm install
npx prisma migrate dev     # create the tables
npm run dev:sync           # sync server on :1234
npm run dev                # app on :3000
```

Open http://localhost:3000, create a trip, then open the invite link in a private window to be a second person.

## Tests

```bash
npm test          # unit + Postgres + WebSocket integration tests (needs DATABASE_URL)
npm run typecheck
```

CI runs both, plus a production build, against a Postgres service.

## Layout

```
prisma/schema.prisma        data model (read the comments)
src/lib/itinerary/          Yjs itinerary model, pure and shared
src/lib/sync-token.ts       HMAC tokens for the sync server
src/server/                 trips, invites, polls, votes (Prisma)
src/app/                    Next.js routes and server actions
src/hooks/useTripSync.ts    Y.Doc + IndexedDB + Hocuspocus provider + presence
src/components/             UI
sync-server/                Hocuspocus server and its integration tests
```

## Deploying

- Next.js: any Node host or Vercel. Set `DATABASE_URL`, `SYNC_TOKEN_SECRET`, `NEXT_PUBLIC_SYNC_URL` (`wss://…`).
- Sync server: one always-on Node process (Fly.io, Railway, Render…) with `DATABASE_URL`, `SYNC_TOKEN_SECRET`, `PORT`. Run `npm run start:sync`. `/healthz` returns `ok`.
- Run `npm run db:deploy` on release to apply migrations.

## Known limits (V1)

- The sync server trusts the shape of Yjs updates from members. A buggy or malicious member of a trip could write junk into that trip's itinerary. Schema validation of updates is a later step.
- One sync server process. Scaling out needs the Hocuspocus Redis extension.
- There's no way to remove a member yet. When there is, their sync token stops renewing within 10 minutes, but an open socket should also be dropped.
