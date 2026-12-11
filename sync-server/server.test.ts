/**
 * End-to-end tests of the sync layer: a real Hocuspocus server on a random
 * port, real Postgres, and HocuspocusProvider clients talking over WebSockets.
 */
import { HocuspocusProvider } from "@hocuspocus/provider";
import type { Server } from "@hocuspocus/server";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addDay, addItem, editItemText, snapshot } from "../src/lib/itinerary/model.ts";
import { SERVER_DATA_CHANGED, docNameForTrip } from "../src/lib/sync-protocol.ts";
import { createSyncToken } from "../src/lib/sync-token.ts";
import { testDb } from "../src/server/test-db.ts";
import { createTrip, joinTrip } from "../src/server/trips.ts";
import { createSyncServer } from "./server.ts";

const secret = "integration-test-secret";
const { db, reset } = testDb();

let server: Server;
let url: string;
const providers: HocuspocusProvider[] = [];

async function startServer() {
  server = createSyncServer({ db, port: 0, secret, debounce: 50, quiet: true });
  await server.listen();
  url = `ws://127.0.0.1:${server.address.port}`;
}

function waitFor(check: () => boolean, label: string, timeout = 3000) {
  return new Promise<void>((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (check()) return resolve();
      if (Date.now() - started > timeout) return reject(new Error(`Timed out: ${label}`));
      setTimeout(tick, 10);
    };
    tick();
  });
}

function connect(tripId: string, memberId: string, name: string, token?: string) {
  const doc = new Y.Doc();
  const events = { authFailed: false, stateless: [] as string[] };
  const provider = new HocuspocusProvider({
    url,
    name: docNameForTrip(tripId),
    document: doc,
    token: token ?? createSyncToken({ tripId, memberId, name }, { secret }),
    onAuthenticationFailed: () => {
      events.authFailed = true;
    },
    onStateless: ({ payload }) => {
      events.stateless.push(payload);
    },
  });
  providers.push(provider);
  return { doc, provider, events };
}

async function setupTrip() {
  const trip = await createTrip(db, { name: "Kyoto", organiserName: "Ana", deviceKeyHash: "a" });
  const ben = await joinTrip(db, { inviteCode: trip.inviteCode, displayName: "Ben", deviceKeyHash: "b" });
  return { tripId: trip.id, ana: trip.members[0], ben };
}

beforeEach(async () => {
  await reset();
  await startServer();
});

afterEach(async () => {
  for (const p of providers.splice(0)) p.destroy();
  await server.destroy();
});

afterAll(() => db.$disconnect());

describe("sync server", () => {
  it("relays edits between two members in real time", async () => {
    const { tripId, ana, ben } = await setupTrip();
    const a = connect(tripId, ana.id, "Ana");
    const b = connect(tripId, ben.id, "Ben");
    await waitFor(() => a.provider.isSynced && b.provider.isSynced, "initial sync");

    const day = addDay(a.doc, { label: "Arrival" });
    const item = addItem(a.doc, day, { title: "Check in", createdBy: ana.id });
    await waitFor(() => snapshot(b.doc).itemsByDay[day]?.length === 1, "b sees a's item");

    editItemText(b.doc, item, "notes", "Ask for late checkout");
    await waitFor(
      () => snapshot(a.doc).itemsByDay[day][0].notes === "Ask for late checkout",
      "a sees b's note",
    );
  });

  it("shares presence through awareness", async () => {
    const { tripId, ana, ben } = await setupTrip();
    const a = connect(tripId, ana.id, "Ana");
    const b = connect(tripId, ben.id, "Ben");
    a.provider.setAwarenessField("user", { name: "Ana" });
    await waitFor(
      () =>
        [...(b.provider.awareness?.getStates().values() ?? [])].some(
          (s) => s.user?.name === "Ana",
        ),
      "b sees ana's presence",
    );
  });

  it("rejects forged, expired and wrong-trip tokens", async () => {
    const { tripId, ana } = await setupTrip();
    const other = await createTrip(db, { name: "Other", organiserName: "Zed", deviceKeyHash: "z" });

    const forged = connect(tripId, ana.id, "Ana", createSyncToken(
      { tripId, memberId: ana.id, name: "Ana" },
      { secret: "not-the-server-secret" },
    ));
    const expired = connect(tripId, ana.id, "Ana", createSyncToken(
      { tripId, memberId: ana.id, name: "Ana" },
      { secret, ttlSeconds: -1 },
    ));
    // A real member of another trip asking for this trip's document.
    const wrongTrip = connect(tripId, other.members[0].id, "Zed", createSyncToken(
      { tripId: other.id, memberId: other.members[0].id, name: "Zed" },
      { secret },
    ));
    // Token claims this trip, but the member belongs to another one.
    const notMember = connect(tripId, other.members[0].id, "Zed");

    await waitFor(
      () => [forged, expired, wrongTrip, notMember].every((c) => c.events.authFailed),
      "all rejected",
    );
  });

  it("merges edits made offline when the client reconnects", async () => {
    const { tripId, ana, ben } = await setupTrip();
    const a = connect(tripId, ana.id, "Ana");
    const b = connect(tripId, ben.id, "Ben");
    await waitFor(() => a.provider.isSynced && b.provider.isSynced, "initial sync");
    const day = addDay(a.doc, { label: "Day 1" });
    const item = addItem(a.doc, day, { title: "Temple", createdBy: ana.id });
    editItemText(a.doc, item, "notes", "Arrive early");
    await waitFor(() => snapshot(b.doc).itemsByDay[day]?.[0]?.notes === "Arrive early", "b synced");

    // Ben loses connection and keeps editing; Ana edits the same note online.
    b.provider.disconnect();
    editItemText(b.doc, item, "notes", "Arrive early, bring cash");
    addItem(b.doc, day, { title: "Ramen (offline)", createdBy: ben.id });
    editItemText(a.doc, item, "notes", "Please arrive early");
    await new Promise((r) => setTimeout(r, 100));
    expect(snapshot(a.doc).itemsByDay[day]).toHaveLength(1);

    await b.provider.connect();
    const merged = "Please arrive early, bring cash";
    await waitFor(
      () =>
        snapshot(a.doc).itemsByDay[day].length === 2 &&
        snapshot(a.doc).itemsByDay[day][0].notes === merged &&
        snapshot(b.doc).itemsByDay[day][0].notes === merged,
      "offline edits merged on both sides",
    );
    expect(JSON.stringify(snapshot(a.doc))).toBe(JSON.stringify(snapshot(b.doc)));
  });

  it("persists the document to Postgres and loads it after a restart", async () => {
    const { tripId, ana } = await setupTrip();
    const a = connect(tripId, ana.id, "Ana");
    await waitFor(() => a.provider.isSynced, "sync");
    const day = addDay(a.doc, { label: "Day 1" });
    addItem(a.doc, day, { title: "Fushimi Inari", createdBy: ana.id });
    await waitFor(() => !a.provider.hasUnsyncedChanges, "server acknowledged");

    // Stop the server (flushes pending stores) and start a fresh one.
    for (const p of providers.splice(0)) p.destroy();
    await server.destroy();
    const row = await db.tripDoc.findUnique({ where: { tripId } });
    expect(row?.state.length).toBeGreaterThan(0);
    await startServer();

    const later = connect(tripId, ana.id, "Ana");
    await waitFor(() => later.provider.isSynced, "sync after restart");
    expect(snapshot(later.doc).itemsByDay[day].map((i) => i.title)).toEqual(["Fushimi Inari"]);
  });

  it("relays only the server-data-changed signal to other members", async () => {
    const { tripId, ana, ben } = await setupTrip();
    const a = connect(tripId, ana.id, "Ana");
    const b = connect(tripId, ben.id, "Ben");
    await waitFor(() => a.provider.isSynced && b.provider.isSynced, "initial sync");
    a.provider.sendStateless("something-else");
    a.provider.sendStateless(SERVER_DATA_CHANGED);
    await waitFor(() => b.events.stateless.length > 0, "b notified");
    expect(b.events.stateless).toEqual([SERVER_DATA_CHANGED]);
    expect(a.events.stateless).toEqual([]);
  });
});
